import { query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, isCorporate } from "./locationScope.ts";
import { CERT_LABELS, UTAH_TRAINING_TOPICS } from "./staffCompliance.ts";
import { EXCEPTION_OUTCOMES, classifyDoseOutcome, reportDays, MAX_REPORT_DAYS } from "./surveyLogic.ts";
import { buildCareExceptions, type CareExceptionReport } from "./careExceptions.ts";
import { can } from "./permissionGuard.ts";

// Survey reports are read by leadership and clinical staff (edit); the audit trail by leadership only (manage)
const MAX_RESIDENTS = 500;
const MAX_ROWS = 2000;
const CERT_TYPES = ["cna_license", "cpr_first_aid", "food_handler", "background_check", "tb_test"] as const;

type Scope = { user: Doc<"users">; locationId: Id<"locations"> | undefined; allLocations: boolean };

/** Corporate can view all locations or pick one; everyone else is locked to their own */
async function requireScope(ctx: QueryCtx, need: "edit" | "manage", locationId?: Id<"locations">): Promise<Scope> {
  const user = await getCurrentUser(ctx);
  if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  if (!(await can(ctx, user, "survey_reports", need))) {
    throw new ConvexError({ message: "You don't have access to survey reports", code: "FORBIDDEN" });
  }
  if (isCorporate(user)) return { user, locationId, allLocations: !locationId };
  if (!user.locationId) throw new ConvexError({ message: "Your account has no location assigned", code: "FORBIDDEN" });
  return { user, locationId: user.locationId, allLocations: false };
}

function inScope(scope: Scope, locationId: Id<"locations"> | undefined) {
  return scope.allLocations || locationId === scope.locationId;
}

async function scopedResidents(ctx: QueryCtx, scope: Scope) {
  const { locationId } = scope;
  if (locationId) {
    return ctx.db
      .query("leads")
      .withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "moved_in"))
      .take(MAX_RESIDENTS);
  }
  return ctx.db.query("leads").withIndex("by_stage", (q) => q.eq("stage", "moved_in")).take(MAX_RESIDENTS);
}

/** Batch-load user names for "who" columns */
async function nameMap(ctx: QueryCtx, ids: Iterable<Id<"users"> | undefined>) {
  const unique = [...new Set([...ids].filter((id): id is Id<"users"> => !!id))];
  const users = await Promise.all(unique.map((id) => ctx.db.get(id)));
  const map = new Map<Id<"users">, string>();
  users.forEach((u, i) => map.set(unique[i], u?.name ?? u?.email ?? "Staff"));
  return map;
}

const fullName = (lead: Doc<"leads">) => `${lead.firstName} ${lead.lastName}`;

function requireDays(startDate: string, endDate: string) {
  const days = reportDays(startDate, endDate);
  if (!days) {
    throw new ConvexError({ message: `Pick a valid range of ${MAX_REPORT_DAYS} days or less`, code: "BAD_REQUEST" });
  }
  return days;
}

// ─── Medication exceptions ───────────────────────────────────────────────────

export const getMedicationExceptions = query({
  args: {
    startDate: v.string(),
    endDate: v.string(),
    // Browser's getTimezoneOffset(), so due times match the facility clock
    tzOffsetMinutes: v.number(),
    locationId: v.optional(v.id("locations")),
  },
  handler: async (ctx, args) => {
    const scope = await requireScope(ctx, "edit", args.locationId);
    const days = requireDays(args.startDate, args.endDate);
    const residents = await scopedResidents(ctx, scope);
    const residentMap = new Map(residents.map((r) => [r._id, r]));

    const [medLists, admins] = await Promise.all([
      Promise.all(residents.map((r) => ctx.db.query("medications").withIndex("by_lead", (q) => q.eq("leadId", r._id)).take(100))),
      ctx.db
        .query("med_administrations")
        .withIndex("by_date", (q) => q.gte("date", args.startDate).lte("date", args.endDate))
        .take(16000),
    ]);
    const adminMap = new Map(admins.map((a) => [`${a.date}|${a.medicationId}|${a.timeWindow}`, a]));
    const medsWithHistory = new Set(admins.map((a) => a.medicationId));
    // Discontinued meds still count for days they were charted
    const meds = medLists.flat().filter((m) => m.type === "scheduled" && (m.isActive || medsWithHistory.has(m._id)));

    const now = Date.now();
    const totals = { scheduled: 0, onTime: 0, late: 0, missed: 0, refused: 0, held: 0 };
    const exceptions: Array<{
      date: string; timeWindow: string; residentName: string; unitNumber: string | null; leadId: Id<"leads">;
      medName: string; dose: string; isControlled: boolean; outcome: string; administeredAt: string | null;
      administeredBy: Id<"users"> | undefined; note: string | null;
    }> = [];

    for (const date of days) {
      for (const med of meds) {
        if ((med.startDate && med.startDate > date) || (med.endDate && med.endDate < date)) continue;
        const lead = residentMap.get(med.leadId);
        if (!lead) continue;
        for (const tw of med.timeWindows) {
          const admin = adminMap.get(`${date}|${med._id}|${tw}`);
          // A discontinued med with no record that day was not on the MAR
          if (!med.isActive && !admin) continue;
          const outcome = classifyDoseOutcome(
            { date, timeWindow: tw, status: admin?.status ?? null, administeredAt: admin?.administeredAt ?? null },
            args.tzOffsetMinutes,
            now,
          );
          if (outcome === "pending" || outcome === "na") continue;
          totals.scheduled++;
          if (outcome === "on_time") totals.onTime++;
          else if (outcome === "late" || outcome === "missed" || outcome === "refused" || outcome === "held") totals[outcome]++;
          if (EXCEPTION_OUTCOMES.has(outcome) && exceptions.length < MAX_ROWS) {
            exceptions.push({
              date, timeWindow: tw, residentName: fullName(lead), unitNumber: lead.unitNumber ?? null, leadId: lead._id,
              medName: med.name, dose: med.dose, isControlled: !!med.isControlled, outcome,
              administeredAt: admin?.administeredAt ?? null, administeredBy: admin?.administeredBy, note: admin?.note ?? null,
            });
          }
        }
      }
    }

    const names = await nameMap(ctx, exceptions.map((e) => e.administeredBy));
    const settled = totals.onTime + totals.late + totals.missed;
    return {
      totals: { ...totals, onTimeRate: settled > 0 ? Math.round((totals.onTime / settled) * 100) : null },
      rows: exceptions
        .sort((a, b) => b.date.localeCompare(a.date) || a.residentName.localeCompare(b.residentName))
        .map(({ administeredBy, ...e }) => ({ ...e, staffName: administeredBy ? names.get(administeredBy) ?? "Staff" : null })),
      truncated: residents.length >= MAX_RESIDENTS || exceptions.length >= MAX_ROWS,
    };
  },
});

// ─── Personal care (ADL) exceptions ──────────────────────────────────────────

/** Missed, refused and poor-intake ADL care, for the surveyor's care-delivery review */
export const getCareExceptions = query({
  args: { startDate: v.string(), endDate: v.string(), tzOffsetMinutes: v.number(), locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args): Promise<CareExceptionReport> => {
    const scope = await requireScope(ctx, "edit", args.locationId);
    const days = requireDays(args.startDate, args.endDate);
    const residents = await scopedResidents(ctx, scope);
    return buildCareExceptions(ctx, residents, days, args.tzOffsetMinutes, Date.now());
  },
});

// ─── Controlled substance counts ─────────────────────────────────────────────

export const getControlledCountReport = query({
  args: { startIso: v.string(), endIso: v.string(), locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const scope = await requireScope(ctx, "edit", args.locationId);
    const counts = (
      await ctx.db
        .query("controlled_counts")
        .withIndex("by_counted_at", (q) => q.gte("countedAt", args.startIso).lt("countedAt", args.endIso))
        .order("desc")
        .take(MAX_ROWS)
    ).filter((c) => inScope(scope, c.locationId));

    const flagged = counts.filter((c) => c.status !== "ok");
    const [names, details] = await Promise.all([
      nameMap(ctx, flagged.flatMap((c) => [c.countedBy, c.resolvedBy])),
      Promise.all(flagged.map(async (c) => {
        const [lead, med] = await Promise.all([ctx.db.get(c.leadId), ctx.db.get(c.medicationId)]);
        return { lead, med };
      })),
    ]);

    return {
      totals: {
        counts: counts.length,
        discrepancies: flagged.length,
        open: flagged.filter((c) => c.status === "discrepancy").length,
        resolved: flagged.filter((c) => c.status === "resolved").length,
      },
      rows: flagged.map((c, i) => ({
        _id: c._id,
        countedAt: c.countedAt,
        shift: c.shift,
        residentName: details[i].lead ? fullName(details[i].lead) : "Unknown resident",
        medName: details[i].med ? `${details[i].med.name} ${details[i].med.dose}` : "Medication",
        expectedCount: c.expectedCount,
        actualCount: c.actualCount,
        countedBy: names.get(c.countedBy) ?? "Staff",
        witnessName: c.witnessName ?? null,
        note: c.note ?? null,
        status: c.status,
        resolvedBy: c.resolvedBy ? names.get(c.resolvedBy) ?? "Staff" : null,
        resolvedAt: c.resolvedAt ?? null,
        resolutionNote: c.resolutionNote ?? null,
      })),
      truncated: counts.length >= MAX_ROWS,
    };
  },
});

// ─── Incidents ───────────────────────────────────────────────────────────────

export const getIncidentReport = query({
  args: { startDate: v.string(), endDate: v.string(), locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const scope = await requireScope(ctx, "edit", args.locationId);
    requireDays(args.startDate, args.endDate);
    const incidents = (
      await ctx.db
        .query("incidents")
        .withIndex("by_incident_date", (q) => q.gte("incidentDate", args.startDate).lte("incidentDate", `${args.endDate}\uffff`))
        .order("desc")
        .take(MAX_ROWS)
    ).filter((i) => inScope(scope, i.locationId));

    const names = await nameMap(ctx, incidents.map((i) => i.createdBy));
    const byType: Record<string, number> = {};
    for (const i of incidents) byType[i.incidentType] = (byType[i.incidentType] ?? 0) + 1;
    // Notification gaps are what surveyors cite most often
    const needsNotice = (i: Doc<"incidents">) => i.severity === "high" || i.severity === "critical" || !!i.injuryOccurred;

    return {
      totals: {
        total: incidents.length,
        open: incidents.filter((i) => i.status !== "closed").length,
        withInjury: incidents.filter((i) => i.injuryOccurred).length,
        notificationGaps: incidents.filter((i) => needsNotice(i) && (!i.physicianNotified || !i.familyNotified)).length,
        byType,
      },
      rows: incidents.map((i) => ({
        _id: i._id,
        incidentDate: i.incidentDate,
        incidentTime: i.incidentTime ?? null,
        residentName: i.residentName ?? "Facility",
        incidentType: i.incidentType,
        severity: i.severity,
        status: i.status,
        description: i.description,
        immediateAction: i.immediateAction ?? null,
        injuryOccurred: !!i.injuryOccurred,
        physicianNotified: !!i.physicianNotified,
        familyNotified: !!i.familyNotified,
        notificationGap: needsNotice(i) && (!i.physicianNotified || !i.familyNotified),
        followUpNotes: i.followUpNotes ?? null,
        resolvedAt: i.resolvedAt ?? null,
        reportedBy: names.get(i.createdBy) ?? "Staff",
      })),
      truncated: incidents.length >= MAX_ROWS,
    };
  },
});

// ─── Staff certifications & training ─────────────────────────────────────────

export const getStaffTrainingReport = query({
  args: { year: v.number(), today: v.string(), locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const scope = await requireScope(ctx, "edit", args.locationId);
    const { locationId } = scope;
    const users = locationId
      ? await ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(1000)
      : await ctx.db.query("users").take(1000);
    const staff = users.filter((u) => u.isActive !== false && u.name && u.role);

    const soon = new Date(`${args.today}T00:00:00Z`);
    soon.setUTCDate(soon.getUTCDate() + 60);
    const soonStr = soon.toISOString().slice(0, 10);

    const rows = await Promise.all(staff.map(async (u) => {
      const [certs, training, orientation] = await Promise.all([
        ctx.db.query("staff_certifications").withIndex("by_user", (q) => q.eq("userId", u._id)).take(50),
        ctx.db.query("staff_training").withIndex("by_user_and_year", (q) => q.eq("userId", u._id).eq("year", args.year)).take(50),
        ctx.db.query("staff_orientation").withIndex("by_user", (q) => q.eq("userId", u._id)).first(),
      ]);
      const certStatus: Record<string, { status: string; expiryDate: string | null }> = {};
      for (const type of CERT_TYPES) {
        // Latest expiry wins when a cert was renewed
        const latest = certs.filter((c) => c.type === type).sort((a, b) => (b.expiryDate ?? "").localeCompare(a.expiryDate ?? ""))[0];
        const exp = latest?.expiryDate;
        certStatus[type] = {
          status: !latest ? "missing" : !exp ? "on_file" : exp < args.today ? "expired" : exp <= soonStr ? "expiring" : "current",
          expiryDate: exp ?? null,
        };
      }
      const topicsDone = new Set(training.filter((t) => t.isComplete).map((t) => t.topic)).size;
      const hours = training.reduce((sum, t) => sum + (t.isComplete ? t.hoursCompleted ?? 0 : 0), 0);
      const orientationStatus = !orientation
        ? "not_recorded"
        : orientation.orientationCompletedDate
          ? "complete"
          : orientation.orientationDueDate < args.today ? "overdue" : "in_progress";
      return {
        userId: u._id,
        name: u.name ?? "Staff",
        role: u.role ?? "",
        hireDate: u.hireDate ?? orientation?.hireDate ?? null,
        certs: certStatus,
        topicsComplete: topicsDone,
        topicsTotal: UTAH_TRAINING_TOPICS.length,
        trainingHours: hours,
        orientationStatus,
      };
    }));

    rows.sort((a, b) => a.name.localeCompare(b.name));
    const expired = rows.reduce((n, r) => n + Object.values(r.certs).filter((c) => c.status === "expired").length, 0);
    return {
      certTypes: CERT_TYPES.map((t) => ({ key: t, label: CERT_LABELS[t] })),
      totals: {
        staff: rows.length,
        expiredCerts: expired,
        expiringCerts: rows.reduce((n, r) => n + Object.values(r.certs).filter((c) => c.status === "expiring").length, 0),
        trainingComplete: rows.filter((r) => r.topicsComplete >= r.topicsTotal).length,
        orientationOverdue: rows.filter((r) => r.orientationStatus === "overdue").length,
      },
      rows,
    };
  },
});

// ─── Audit trail export ──────────────────────────────────────────────────────

export const getAuditTrail = query({
  args: { startIso: v.string(), endIso: v.string(), resourceType: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requireScope(ctx, "manage");
    const start = Date.parse(args.startIso);
    const end = Date.parse(args.endIso);
    if (Number.isNaN(start) || Number.isNaN(end) || start > end) {
      throw new ConvexError({ message: "Invalid date range", code: "BAD_REQUEST" });
    }
    const logs = await ctx.db
      .query("audit_logs")
      .withIndex("by_creation_time", (q) => q.gte("_creationTime", start).lt("_creationTime", end))
      .order("desc")
      .take(MAX_ROWS);
    const rows = args.resourceType ? logs.filter((l) => l.resourceType === args.resourceType) : logs;
    return {
      rows: rows.map((l) => ({
        _id: l._id,
        at: l._creationTime,
        userName: l.userName ?? "System",
        userEmail: l.userEmail ?? null,
        action: l.action,
        resourceType: l.resourceType,
        resourceLabel: l.resourceLabel ?? null,
        description: l.description,
        before: l.before ?? null,
        after: l.after ?? null,
      })),
      truncated: logs.length >= MAX_ROWS,
    };
  },
});
