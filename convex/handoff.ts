import { query, mutation } from "./_generated/server";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, isCorporate, defaultLocation, canAccessLocation } from "./locationScope.ts";
import { shiftValidator, scopedResidents } from "./careCharting.ts";
import { buildCareExceptions, type CareExceptionRow } from "./careExceptions.ts";
import type { Shift } from "./careChartingLogic.ts";
import { UPCOMING_HOURS, addDays, daysOverdue, localToUtcMs, residentNoteProblem, shiftForWindow, shiftWindow, vitalFlags, MAX_NOTES_PER_RESIDENT } from "./handoffLogic.ts";
import { NORMAL_RANGES } from "./vitals.ts";
import { residentClinicalStatus } from "./clinicalReviews.ts";
import { describeDue, type ReviewKind } from "./clinicalReviewLogic.ts";
import { can } from "./permissionGuard.ts";
import { logAction } from "./auditLog.ts";
import { collectLoggedChanges } from "./handoffChanges.ts";
import { CHANGE_TAB, groupChanges, toneFor, type ChangeGroup, type ChangeItem } from "./handoffChangesLogic.ts";
import { buildSafetySummary, latestFallRisk, type SafetySummary } from "./residentSafetyLogic.ts";

const MAX_NOTES = 4000;
const MAX_VITALS_PER_RESIDENT = 30;
// Enough recent assessments to find the latest fall-risk one for the resident rows
const RECENT_ASSESSMENTS = 20;
const MAX_RESIDENT_NOTES = 1000;
const SHIFT_NAMES: Record<Shift, string> = { day: "day", evening: "evening", night: "night" };

type Staff = Doc<"users">;

async function requireStaff(ctx: QueryCtx | MutationCtx): Promise<Staff> {
  const user = await getCurrentUser(ctx);
  if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  if (!(await can(ctx, user, "shift_handoff", "edit"))) {
    throw new ConvexError({ message: "Shift handoff is for care staff", code: "FORBIDDEN" });
  }
  return user;
}

/** Location staff always use their own community; corporate picks one. */
function resolveLocation(user: Staff, locationId: Id<"locations"> | undefined): Id<"locations"> {
  const loc = isCorporate(user) ? locationId ?? defaultLocation(user) : user.locationId;
  if (!loc) throw new ConvexError({ message: "Choose a community first", code: "BAD_REQUEST" });
  return loc;
}

function checkDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ConvexError({ message: "Date must be YYYY-MM-DD", code: "BAD_REQUEST" });
}

async function findHandoff(ctx: QueryCtx | MutationCtx, locationId: Id<"locations">, date: string, shift: Shift) {
  return ctx.db
    .query("shift_handoffs")
    .withIndex("by_location_and_date_and_shift", (q) => q.eq("locationId", locationId).eq("date", date).eq("shift", shift))
    .unique();
}

async function staffNames(ctx: QueryCtx, ids: (Id<"users"> | undefined)[]) {
  const unique = [...new Set(ids.filter((id): id is Id<"users"> => !!id))];
  const docs = await Promise.all(unique.map((id) => ctx.db.get(id)));
  return new Map(docs.flatMap((u) => (u ? [[u._id, u.name ?? u.email ?? "Staff"] as const] : [])));
}

// ─── Report ──────────────────────────────────────────────────────────────────

type ResidentRef = { leadId: Id<"leads"> | null; residentName: string; unitNumber: string | null };

export type ResidentHandoffNote = { id: Id<"handoff_notes">; text: string; by: string; at: string };

export type HandoffResident = {
  leadId: Id<"leads">;
  residentName: string;
  unitNumber: string | null;
  safety: SafetySummary;
  /** Has at least one item in "Changed since last shift" */
  changed: boolean;
  notes: ResidentHandoffNote[];
};

export type HandoffReport = {
  locationId: Id<"locations">;
  shiftStart: string;
  shiftEnd: string;
  inProgress: boolean;
  incidents: (ResidentRef & { id: Id<"incidents">; type: string; severity: string; status: string; when: string; description: string })[];
  vitals: (ResidentRef & { id: Id<"vitals">; recordedAt: string; flags: string[]; recordedBy: string | null })[];
  prnDoses: (ResidentRef & { id: Id<"med_administrations">; medication: string; givenAt: string | null; reason: string | null; effectiveness: string | null; givenBy: string | null })[];
  refusedMeds: (ResidentRef & { id: Id<"med_administrations">; medication: string; timeWindow: string; status: "refused" | "held"; note: string | null; by: string | null })[];
  missedCare: CareExceptionRow[];
  workOrders: { id: Id<"work_orders">; type: string; priority: string; status: string; description: string; place: string | null; residentName: string | null }[];
  appointments: (ResidentRef & { id: Id<"appointments">; title: string; startTime: string; allDay: boolean; location: string | null })[];
  /** Significant weight loss and reassessments / service plans due soon (overdue ones are in `overdueReviews`) */
  clinicalWatch: (ResidentRef & { id: string; kind: "weight" | "review"; title: string; detail: string; overdue: boolean })[];
  /** Everything that changed during the shift, one group per resident, most urgent first */
  changes: ChangeGroup[];
  /** Reassessments and service plan reviews past their due date, kept apart so they don't bury the changes */
  overdueReviews: (ResidentRef & { leadId: Id<"leads">; id: string; kind: ReviewKind; label: string; dueDate: string; daysOverdue: number })[];
  /** Every resident at the community with their critical safety facts and this handoff's notes */
  residents: HandoffResident[];
  notes: { text: string; by: string | null; updatedAt: string | null };
  acks: { userId: Id<"users">; name: string; acknowledgedAt: string }[];
  acknowledgedByMe: boolean;
  truncated: boolean;
};

/** Everything the incoming shift needs to know, built live from the records charted during the shift. */
export const report = query({
  args: {
    date: v.string(),
    shift: shiftValidator,
    tzOffsetMinutes: v.number(),
    locationId: v.optional(v.id("locations")),
  },
  handler: async (ctx, args): Promise<HandoffReport | null> => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "shift_handoff", "edit"))) return null;
    checkDate(args.date);
    const locationId = isCorporate(user) ? args.locationId ?? user.locationId : user.locationId;
    if (!locationId) return null;

    const now = Date.now();
    const { startMs, endMs } = shiftWindow(args.date, args.shift, args.tzOffsetMinutes);
    const startIso = new Date(startMs).toISOString();
    const endIso = new Date(endMs).toISOString();
    const nextDay = addDays(args.date, 1);

    const residents = await scopedResidents(ctx, user, locationId);
    const byId = new Map(residents.map((r) => [r._id, r]));
    const ref = (leadId: Id<"leads"> | undefined, fallback?: string): ResidentRef => {
      const lead = leadId ? byId.get(leadId) : undefined;
      return {
        leadId: lead?._id ?? null,
        residentName: lead ? `${lead.firstName} ${lead.lastName}`.trim() : fallback ?? "Facility-wide",
        unitNumber: lead?.unitNumber ?? null,
      };
    };

    const [incidentDocs, vitalLists, adminDocs, careReport, openOrders, progressOrders, apptDocs, handoff] = await Promise.all([
      ctx.db.query("incidents")
        .withIndex("by_incident_date", (q) => q.gte("incidentDate", args.date).lte("incidentDate", `${nextDay}\uffff`))
        .take(500),
      Promise.all(residents.map((r) =>
        ctx.db.query("vitals")
          .withIndex("by_lead_and_recorded", (q) => q.eq("leadId", r._id).gte("recordedAt", startIso).lt("recordedAt", endIso))
          .take(MAX_VITALS_PER_RESIDENT),
      )),
      ctx.db.query("med_administrations")
        .withIndex("by_date", (q) => q.gte("date", args.date).lte("date", nextDay))
        .take(5000),
      buildCareExceptions(ctx, residents, [args.date], args.tzOffsetMinutes, now),
      ctx.db.query("work_orders").withIndex("by_status", (q) => q.eq("status", "open")).order("desc").take(300),
      ctx.db.query("work_orders").withIndex("by_status", (q) => q.eq("status", "in_progress")).order("desc").take(300),
      ctx.db.query("appointments")
        .withIndex("by_start", (q) => q.gte("startTime", startIso).lt("startTime", new Date(endMs + UPCOMING_HOURS * 3_600_000).toISOString()))
        .take(500),
      findHandoff(ctx, locationId, args.date, args.shift),
    ]);

    // Incidents: dated within the shift. Without a time, count it on the shift's start date.
    const incidents = incidentDocs
      .filter((i) => i.locationId === locationId)
      .flatMap((i) => {
        const at = localToUtcMs(i.incidentDate, i.incidentTime, args.tzOffsetMinutes);
        const inShift = at === null ? i.incidentDate.slice(0, 10) === args.date && args.shift === "day" : at >= startMs && at < endMs;
        if (!inShift) return [];
        return [{
          ...ref(i.leadId, i.residentName), id: i._id, type: i.incidentType, severity: i.severity, status: i.status,
          when: at === null ? i.incidentDate.slice(0, 10) : new Date(at).toISOString(), description: i.description,
        }];
      });

    const vitalDocs = vitalLists.flat();
    const vitals = vitalDocs.flatMap((r) => {
      const flags = vitalFlags(r, NORMAL_RANGES);
      return flags.length ? [{ ...ref(r.leadId), id: r._id, recordedAt: r.recordedAt, flags, recordedBy: r.recordedByName ?? null }] : [];
    });

    // MAR: PRN doses given during the shift, and scheduled passes on this shift that were refused or held
    const mine = adminDocs.filter((a) => byId.has(a.leadId));
    const prnDocs = mine.filter((a) =>
      a.timeWindow === "prn" && a.status === "given" && !!a.administeredAt && a.administeredAt >= startIso && a.administeredAt < endIso,
    );
    const refusedDocs = mine.filter((a) =>
      a.date === args.date && (a.status === "refused" || a.status === "held") && shiftForWindow(a.timeWindow) === args.shift,
    );
    const medIds = [...new Set([...prnDocs, ...refusedDocs].map((a) => a.medicationId))];
    const meds = await Promise.all(medIds.map((id) => ctx.db.get(id)));
    const medName = new Map(meds.flatMap((m) => (m ? [[m._id, `${m.name} ${m.dose}`] as const] : [])));
    const names = await staffNames(ctx, [...prnDocs, ...refusedDocs].map((a) => a.administeredBy).concat(handoff?.notesBy));

    const prnDoses = prnDocs.map((a) => ({
      ...ref(a.leadId), id: a._id, medication: medName.get(a.medicationId) ?? "Medication", givenAt: a.administeredAt ?? null,
      reason: a.prnReason ?? null, effectiveness: a.prnEffectiveness ?? null,
      givenBy: a.administeredBy ? names.get(a.administeredBy) ?? null : null,
    }));
    const refusedMeds = refusedDocs.map((a) => ({
      ...ref(a.leadId), id: a._id, medication: medName.get(a.medicationId) ?? "Medication", timeWindow: a.timeWindow,
      status: a.status === "held" ? ("held" as const) : ("refused" as const), note: a.note ?? null,
      by: a.administeredBy ? names.get(a.administeredBy) ?? null : null,
    }));

    const priorityRank = { urgent: 0, normal: 1, low: 2 } as const;
    const workOrders = [...openOrders, ...progressOrders]
      .filter((o) => o.locationId === locationId)
      .sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority] || b._creationTime - a._creationTime)
      .map((o) => ({
        id: o._id, type: o.orderType, priority: o.priority, status: o.status, description: o.description,
        place: o.unitNumber ? `Apt ${o.unitNumber}` : o.location ?? null, residentName: o.residentName ?? null,
      }));

    // Resident appointments from shift start through the next day, so nobody misses an early pickup
    const appointments = apptDocs
      .filter((a) => a.status === "scheduled" && a.leadId && byId.has(a.leadId))
      .map((a) => ({ ...ref(a.leadId), id: a._id, title: a.title, startTime: a.startTime, allDay: !!a.allDay, location: a.location ?? null }));

    const [acks, residentNotes, fallLists, canSeeCodeStatus, canSeeFallRisk] = await Promise.all([
      handoff ? ctx.db.query("shift_handoff_acks").withIndex("by_handoff", (q) => q.eq("handoffId", handoff._id)).take(100) : [],
      handoff ? ctx.db.query("handoff_notes").withIndex("by_handoff_and_lead", (q) => q.eq("handoffId", handoff._id)).take(MAX_RESIDENT_NOTES) : [],
      Promise.all(residents.map((r) =>
        ctx.db.query("assessments").withIndex("by_lead", (q) => q.eq("leadId", r._id)).order("desc").take(RECENT_ASSESSMENTS),
      )),
      can(ctx, user, "code_status", "view"),
      can(ctx, user, "assessments", "edit"),
    ]);

    // Weight loss and review due dates are "as of" the shift date, so past reports stay meaningful.
    // Overdue reviews get their own list so they don't bury what changed.
    const statuses = await Promise.all(residents.map((r) => residentClinicalStatus(ctx, r._id, args.date, Math.min(now, endMs))));
    const clinicalWatch = residents.flatMap((r, i) => {
      const s = statuses[i];
      const weight = s.weightFlags.map((detail, j) => ({
        ...ref(r._id), id: `${r._id}-w${j}`, kind: "weight" as const, title: "Weight loss", detail, overdue: true,
      }));
      const reviews = s.reviews.flatMap((rv) => rv.status !== "due_soon" ? [] : [{
        ...ref(r._id), id: `${r._id}-${rv.kind}`, kind: "review" as const, title: rv.label,
        detail: describeDue(rv.dueDate, args.date), overdue: false,
      }]);
      return [...weight, ...reviews];
    });
    const overdueReviews = residents
      .flatMap((r, i) => statuses[i].reviews.flatMap((rv) => rv.status !== "overdue" ? [] : [{
        ...ref(r._id), leadId: r._id, id: `${r._id}-${rv.kind}`, kind: rv.kind, label: rv.label,
        dueDate: rv.dueDate, daysOverdue: daysOverdue(rv.dueDate, args.date),
      }]))
      .sort((a, b) => b.daysOverdue - a.daysOverdue || a.residentName.localeCompare(b.residentName));

    // What changed: incidents and refused doses from above, plus everything logged during the shift
    const logged = await collectLoggedChanges(ctx, residents, locationId, { startMs, endMs });
    const changeItems: ChangeItem[] = [
      ...incidents.map((i): ChangeItem => {
        const kind = i.type === "fall" ? "fall" : "incident";
        const label = i.type === "fall" ? "Fall" : `${i.type.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase())} incident`;
        return {
          key: i.id, leadId: i.leadId, residentName: i.residentName, unitNumber: i.unitNumber, kind,
          text: `${label} (${i.severity} severity): ${i.description}`, at: i.when.length > 10 ? i.when : null, by: null,
          tone: toneFor(kind, i.severity), tab: CHANGE_TAB[kind],
        };
      }),
      ...refusedMeds.map((m): ChangeItem => ({
        key: m.id, leadId: m.leadId, residentName: m.residentName, unitNumber: m.unitNumber, kind: "med_refusal",
        text: `${m.medication} ${m.status} at the ${m.timeWindow} pass${m.note ? `: ${m.note}` : ""}`, at: null, by: m.by,
        tone: toneFor("med_refusal"), tab: CHANGE_TAB.med_refusal,
      })),
      ...logged.items,
    ];
    const changes = groupChanges(changeItems);
    const changedIds = new Set(changes.flatMap((g) => (g.leadId ? [g.leadId] : [])));

    const notesByLead = new Map<Id<"leads">, ResidentHandoffNote[]>();
    for (const n of residentNotes) {
      const list = notesByLead.get(n.leadId) ?? [];
      list.push({ id: n._id, text: n.text, by: n.authorName, at: n.createdAt });
      notesByLead.set(n.leadId, list);
    }
    const residentRows: HandoffResident[] = residents
      .map((r, i) => ({
        leadId: r._id,
        residentName: `${r.firstName} ${r.lastName}`.trim(),
        unitNumber: r.unitNumber ?? null,
        // Only the three critical facts show on a handoff row; evacuation lives on the resident page
        safety: buildSafetySummary({
          canSeeCareInfo: user.role !== "maintenance", canSeeCodeStatus, canSeeFallRisk, canSeeEvacuation: false,
          advanceDirective: r.advanceDirective, allergies: r.allergies, diet: r.dietaryRestrictions, mobilityAids: r.mobilityAids,
          fallRisk: latestFallRisk(fallLists[i]), evacuation: null,
        }),
        changed: changedIds.has(r._id),
        notes: (notesByLead.get(r._id) ?? []).sort((a, b) => a.at.localeCompare(b.at)),
      }))
      .sort((a, b) => (a.unitNumber ?? "~").localeCompare(b.unitNumber ?? "~", undefined, { numeric: true }) || a.residentName.localeCompare(b.residentName));

    return {
      locationId,
      shiftStart: startIso,
      shiftEnd: endIso,
      inProgress: now >= startMs && now < endMs,
      incidents,
      vitals,
      prnDoses,
      refusedMeds,
      missedCare: careReport.rows.filter((r) => r.shift === args.shift),
      workOrders,
      appointments,
      clinicalWatch,
      changes,
      overdueReviews,
      residents: residentRows,
      notes: {
        text: handoff?.notes ?? "",
        by: handoff?.notesBy ? names.get(handoff.notesBy) ?? null : null,
        updatedAt: handoff?.notesUpdatedAt ?? null,
      },
      acks: acks.map((a) => ({ userId: a.userId, name: a.userName, acknowledgedAt: a.acknowledgedAt })),
      acknowledgedByMe: acks.some((a) => a.userId === user._id),
      truncated: careReport.truncated || logged.truncated || incidentDocs.length >= 500 || adminDocs.length >= 5000 || apptDocs.length >= 500,
    };
  },
});

// ─── Notes & acknowledgement ────────────────────────────────────────────────

const target = { date: v.string(), shift: shiftValidator, locationId: v.optional(v.id("locations")) };

async function getOrCreateHandoff(ctx: MutationCtx, locationId: Id<"locations">, date: string, shift: Shift) {
  const existing = await findHandoff(ctx, locationId, date, shift);
  if (existing) return existing;
  const id = await ctx.db.insert("shift_handoffs", { locationId, date, shift, notes: "" });
  const created = await ctx.db.get(id);
  if (!created) throw new ConvexError({ message: "Couldn't start the handoff", code: "NOT_FOUND" });
  return created;
}

/** Outgoing staff's free-text notes for the next shift. */
export const saveNotes = mutation({
  args: { ...target, notes: v.string() },
  handler: async (ctx, args) => {
    const user = await requireStaff(ctx);
    checkDate(args.date);
    const notes = args.notes.trim();
    if (notes.length > MAX_NOTES) throw new ConvexError({ message: `Keep notes under ${MAX_NOTES} characters`, code: "BAD_REQUEST" });
    const handoff = await getOrCreateHandoff(ctx, resolveLocation(user, args.locationId), args.date, args.shift);
    await ctx.db.patch(handoff._id, { notes, notesBy: user._id, notesUpdatedAt: new Date().toISOString() });
    return null;
  },
});

/** Incoming staff confirm they read the handoff. Each person signs once; the time is kept and audit-logged. */
export const acknowledge = mutation({
  args: target,
  handler: async (ctx, args) => {
    const user = await requireStaff(ctx);
    checkDate(args.date);
    const locationId = resolveLocation(user, args.locationId);
    const handoff = await getOrCreateHandoff(ctx, locationId, args.date, args.shift);
    const already = await ctx.db
      .query("shift_handoff_acks")
      .withIndex("by_handoff_and_user", (q) => q.eq("handoffId", handoff._id).eq("userId", user._id))
      .first();
    if (already) throw new ConvexError({ message: "You already signed this handoff", code: "CONFLICT" });
    const name = user.name ?? user.email ?? "Staff";
    const acknowledgedAt = new Date().toISOString();
    await ctx.db.insert("shift_handoff_acks", { handoffId: handoff._id, userId: user._id, userName: name, acknowledgedAt });
    const location = await ctx.db.get("locations", locationId);
    await logAction(ctx, {
      action: "shift_handoff.sign", resourceType: "shift_handoff", resourceId: handoff._id,
      resourceLabel: `${args.date} ${SHIFT_NAMES[args.shift]} shift`,
      after: { signedBy: name, signedAt: acknowledgedAt },
      description: `${name} signed the ${SHIFT_NAMES[args.shift]} shift handoff for ${args.date}${location ? ` at ${location.name}` : ""}`,
    });
    return null;
  },
});

/** A short note about one resident from the outgoing shift. Kept with its author and time. */
export const addResidentNote = mutation({
  args: { ...target, leadId: v.id("leads"), text: v.string() },
  handler: async (ctx, args) => {
    const user = await requireStaff(ctx);
    checkDate(args.date);
    const problem = residentNoteProblem(args.text);
    if (problem) throw new ConvexError({ message: problem, code: "BAD_REQUEST" });
    const locationId = resolveLocation(user, args.locationId);
    const lead = await ctx.db.get("leads", args.leadId);
    if (!lead || lead.locationId !== locationId) throw new ConvexError({ message: "That resident isn't at this community", code: "NOT_FOUND" });
    const handoff = await getOrCreateHandoff(ctx, locationId, args.date, args.shift);
    const existing = await ctx.db
      .query("handoff_notes")
      .withIndex("by_handoff_and_lead", (q) => q.eq("handoffId", handoff._id).eq("leadId", lead._id))
      .take(MAX_NOTES_PER_RESIDENT);
    if (existing.length >= MAX_NOTES_PER_RESIDENT) {
      throw new ConvexError({ message: "This resident already has the most notes one handoff can hold", code: "BAD_REQUEST" });
    }
    const text = args.text.trim();
    const authorName = user.name ?? user.email ?? "Staff";
    const id = await ctx.db.insert("handoff_notes", {
      handoffId: handoff._id, leadId: lead._id, locationId, date: args.date, shift: args.shift,
      text, authorId: user._id, authorName, createdAt: new Date().toISOString(),
    });
    await logAction(ctx, {
      action: "shift_handoff.resident_note", resourceType: "shift_handoff", resourceId: id,
      resourceLabel: `${lead.firstName} ${lead.lastName}`.trim(),
      description: `Handoff note (${SHIFT_NAMES[args.shift]} shift ${args.date}): ${text}`, leadId: lead._id,
    });
    return id;
  },
});

/** Handoff notes about one resident, newest first, for the History tab. */
export const notesForResident = query({
  args: { leadId: v.string() },
  handler: async (ctx, args): Promise<(ResidentHandoffNote & { date: string; shift: Shift })[] | null> => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "shift_handoff", "edit"))) return null;
    const leadId = ctx.db.normalizeId("leads", args.leadId);
    if (!leadId) return null;
    const lead = await ctx.db.get("leads", leadId);
    if (!lead || !canAccessLocation(user, lead.locationId)) return null;
    const rows = await ctx.db.query("handoff_notes").withIndex("by_lead", (q) => q.eq("leadId", leadId)).order("desc").take(100);
    return rows.map((n) => ({ id: n._id, text: n.text, by: n.authorName, at: n.createdAt, date: n.date, shift: n.shift }));
  },
});
