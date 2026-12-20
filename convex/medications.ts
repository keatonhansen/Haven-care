import { query, mutation } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { Id } from "./_generated/dataModel.d.ts";
import { adjustSupply } from "./refills.ts";
import { logAction } from "./auditLog.ts";
import { diffFields } from "./surveyLogic.ts";
import { queueCosign } from "./medOversight.ts";
import { NURSE_ROLES, describeMedChange } from "./medOversightLogic.ts";
import { REFUSAL_REASONS, doseBlocker } from "./medAssistLogic.ts";
import { notifyClinicalStaff } from "./physicianOrders.ts";
import { checkAllergy, verifyWitness, witnessCandidates } from "./medRules.ts";
import { MIN_CORRECTION_REASON, orderStoppedOn } from "./medRulesLogic.ts";
import { inScope, requireMedOf, requireMedWriter, requireResident, requireStaffWithSession, residentFor, staffWithSession } from "./residentAccess.ts";

const refusalReasonValidator = v.union(
  v.literal("declined"), v.literal("asleep"), v.literal("nausea"), v.literal("side_effects"),
  v.literal("swallowing"), v.literal("out_of_building"), v.literal("npo"), v.literal("other"),
);
import { leavesDuring, toAway, type AwayInfo } from "./residentLeaves.ts";
import { awayAt, localDayBounds, windowInstant } from "./residentLeavesLogic.ts";
import { minutesIntoDayAt, summarizePass, tallyDoses } from "./medPassLogic.ts";

// ─── Medications CRUD ─────────────────────────────────────────────────────────

export const listByResident = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await staffWithSession(ctx);
    if (!user || !(await residentFor(ctx, user, args.leadId))) return [];
    return ctx.db
      .query("medications")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .collect();
  },
});

export const addMedication = mutation({
  args: {
    leadId: v.id("leads"),
    name: v.string(),
    dose: v.string(),
    route: v.union(
      v.literal("oral"),
      v.literal("topical"),
      v.literal("injection"),
      v.literal("inhaled"),
      v.literal("other"),
    ),
    frequency: v.string(),
    type: v.union(v.literal("scheduled"), v.literal("prn")),
    timeWindows: v.array(v.string()),
    instructions: v.optional(v.string()),
    prescriber: v.optional(v.string()),
    startDate: v.optional(v.string()),
    endDate: v.optional(v.string()),
    // Rule 2.6: required (nurse/admin only) when the drug matches one of the resident's allergies
    allergyOverrideReason: v.optional(v.string()),
  },
  handler: async (ctx, { allergyOverrideReason, ...args }) => {
    const user = await requireStaffWithSession(ctx);
    await requireMedWriter(ctx, user);
    const lead = await requireResident(ctx, user, args.leadId);
    await checkAllergy(ctx, user, lead, args.name, allergyOverrideReason);
    const id = await ctx.db.insert("medications", { ...args, isActive: true });
    await queueCosign(ctx, user, { _id: id, leadId: args.leadId, name: args.name, dose: args.dose }, "added",
      `${args.name} ${args.dose}, ${args.route}, ${args.frequency}${args.timeWindows.length ? ` (${args.timeWindows.join(", ")})` : ""}`);
    await logAction(ctx, {
      action: "medication.create", resourceType: "medication", resourceId: id,
      resourceLabel: `${args.name} ${args.dose}`, description: `Added medication ${args.name} ${args.dose} (${args.frequency})`,
      after: { name: args.name, dose: args.dose, frequency: args.frequency, timeWindows: args.timeWindows }, leadId: args.leadId,
    });
    return id;
  },
});

export const updateMedication = mutation({
  args: {
    id: v.id("medications"),
    name: v.optional(v.string()),
    dose: v.optional(v.string()),
    route: v.optional(v.union(
      v.literal("oral"),
      v.literal("topical"),
      v.literal("injection"),
      v.literal("inhaled"),
      v.literal("other"),
    )),
    frequency: v.optional(v.string()),
    type: v.optional(v.union(v.literal("scheduled"), v.literal("prn"))),
    timeWindows: v.optional(v.array(v.string())),
    instructions: v.optional(v.string()),
    prescriber: v.optional(v.string()),
    startDate: v.optional(v.string()),
    endDate: v.optional(v.string()),
    isActive: v.optional(v.boolean()),
    allergyOverrideReason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireStaffWithSession(ctx);
    await requireMedWriter(ctx, user);
    const { id, allergyOverrideReason, ...fields } = args;
    const existing = await ctx.db.get(id);
    if (!existing) throw new ConvexError({ message: "Medication not found", code: "NOT_FOUND" });
    const lead = await requireResident(ctx, user, existing.leadId);
    // Renaming an order to a drug the resident is allergic to is the same as ordering it
    if (fields.name !== undefined && fields.name.trim().toLowerCase() !== existing.name.trim().toLowerCase()) {
      await checkAllergy(ctx, user, lead, fields.name, allergyOverrideReason, id);
    }
    await ctx.db.patch(id, fields);
    const statusChange = fields.isActive !== undefined && fields.isActive !== existing.isActive;
    const clinical = describeMedChange(existing, fields);
    if (statusChange || clinical) {
      const action = statusChange ? (fields.isActive ? "restarted" : "discontinued") : "changed";
      await queueCosign(ctx, user, { ...existing, ...fields, _id: id }, action, clinical || `${existing.name} ${action}`);
    }
    const diff = diffFields(existing, fields);
    if (diff) {
      await logAction(ctx, {
        action: fields.isActive === false && existing.isActive ? "medication.discontinue" : "medication.update",
        resourceType: "medication", resourceId: id, resourceLabel: `${existing.name} ${existing.dose}`,
        description: `Changed ${Object.keys(diff.after).join(", ")} on ${existing.name}`,
        before: diff.before, after: diff.after, leadId: existing.leadId,
      });
    }
  },
});

export const deleteMedication = mutation({
  args: { id: v.id("medications") },
  handler: async (ctx, args) => {
    const user = await requireStaffWithSession(ctx);
    await requireMedWriter(ctx, user);
    const existing = await ctx.db.get(args.id);
    if (!existing) return;
    await requireResident(ctx, user, existing.leadId);
    // A charted order is part of the legal MAR: hard-deleting it would orphan its doses
    const charted = await ctx.db
      .query("med_administrations")
      .withIndex("by_lead_and_date", (q) => q.eq("leadId", existing.leadId))
      .filter((q) => q.eq(q.field("medicationId"), args.id))
      .first();
    if (charted) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "This medication has charted doses. Discontinue it instead of deleting it." });
    }
    await ctx.db.delete(args.id);
    await logAction(ctx, {
      action: "medication.delete", resourceType: "medication", resourceId: args.id,
      resourceLabel: `${existing.name} ${existing.dose}`, description: `Deleted medication ${existing.name} ${existing.dose}`,
      before: { name: existing.name, dose: existing.dose, frequency: existing.frequency, isActive: existing.isActive }, leadId: existing.leadId,
    });
  },
});

// ─── Med Pass / Administrations ───────────────────────────────────────────────

/** Get all medications + their administration records for a given date */
export const getMedPassForDate = query({
  args: { leadId: v.id("leads"), date: v.string() },
  handler: async (ctx, args) => {
    const user = await staffWithSession(ctx);
    if (!user || !(await residentFor(ctx, user, args.leadId))) return [];
    const [meds, admins] = await Promise.all([
      ctx.db
        .query("medications")
        .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
        .collect(),
      ctx.db
        .query("med_administrations")
        .withIndex("by_lead_and_date", (q) =>
          q.eq("leadId", args.leadId).eq("date", args.date),
        )
        .collect(),
    ]);

    const adminMap = new Map<string, typeof admins[0]>();
    for (const a of admins) {
      adminMap.set(`${a.medicationId}|${a.timeWindow}`, a);
    }

    return meds.filter((m) => m.isActive).map((med) => ({
      med,
      windows: med.type === "scheduled"
        ? med.timeWindows.map((tw) => ({
            timeWindow: tw,
            admin: adminMap.get(`${med._id}|${tw}`) ?? null,
          }))
        : [{ timeWindow: "prn", admin: adminMap.get(`${med._id}|prn`) ?? null }],
    }));
  },
});

/** Get med pass for ALL residents on a given date (for the global med pass page) */
export const getMedPassAllResidents = query({
  args: { date: v.string(), tzOffsetMinutes: v.optional(v.number()) },
  handler: async (ctx, args): Promise<{
    leadId: Id<"leads">;
    residentName: string;
    unitNumber: string | null;
    entries: {
      med: {
        _id: Id<"medications">;
        name: string;
        dose: string;
        route: string;
        type: string;
        timeWindows: string[];
        instructions?: string;
        dosesRemaining?: number;
        openRefillRequestId?: Id<"refill_requests">;
        isControlled?: boolean;
        startDate?: string;
        endDate?: string;
      };
      windows: {
        timeWindow: string;
        admin: {
          _id: Id<"med_administrations">;
          status: "pending" | "given" | "refused" | "held" | "na";
          note?: string;
          administeredAt?: string;
          prnReason?: string;
          prnEffectiveness?: "effective" | "partial" | "not_effective";
          refusalReason?: string;
          rnNotified?: boolean;
        } | null;
        /** Resident was out of the building at this dose time */
        away: boolean;
      }[];
    }[];
    totalDue: number;
    totalGiven: number;
    away: AwayInfo | null;
  }[]> => {
    const user = await staffWithSession(ctx);
    if (!user) return [];

    // Only residents in this person's community (corporate: all)
    const residents = await ctx.db
      .query("leads")
      .collect()
      .then((l) => l.filter((r) => r.stage === "moved_in" && inScope(user, r)));

    if (residents.length === 0) return [];

    const tz = args.tzOffsetMinutes ?? 0;
    const bounds = localDayBounds(args.date, tz);
    const [allMeds, allAdmins, leaves] = await Promise.all([
      ctx.db.query("medications").collect(),
      ctx.db
        .query("med_administrations")
        .withIndex("by_date", (q) => q.eq("date", args.date))
        .collect(),
      leavesDuring(ctx, residents, bounds.start, bounds.end),
    ]);

    return residents.map((resident) => {
      const meds = allMeds.filter((m) => m.leadId === resident._id && m.isActive);
      const admins = allAdmins.filter((a) => a.leadId === resident._id);
      const myLeaves = leaves.get(resident._id) ?? [];
      const adminMap = new Map<string, typeof admins[0]>();
      for (const a of admins) {
        adminMap.set(`${a.medicationId}|${a.timeWindow}`, a);
      }
      const isAway = (tw: string) => {
        const at = windowInstant(args.date, tw, tz);
        return !!at && myLeaves.some((l) => awayAt(l, at));
      };

      let totalDue = 0;
      let totalGiven = 0;
      const entries = meds.map((med) => {
        const windows = med.type === "scheduled"
          ? med.timeWindows.map((tw) => {
              const admin = adminMap.get(`${med._id}|${tw}`) ?? null;
              const away = isAway(tw);
              // Doses while the resident is out aren't due here
              if (!away || admin) totalDue++;
              if (admin?.status === "given") totalGiven++;
              return { timeWindow: tw, admin, away };
            })
          : [{ timeWindow: "prn", admin: adminMap.get(`${med._id}|prn`) ?? null, away: false }];
        return { med, windows };
      });

      return {
        leadId: resident._id,
        residentName: `${resident.firstName} ${resident.lastName}`,
        unitNumber: resident.unitNumber ?? null,
        entries,
        totalDue,
        totalGiven,
        away: myLeaves[0] ? toAway(myLeaves[0]) : null,
      };
    });
  },
});

export const recordAdministration = mutation({
  args: {
    medicationId: v.id("medications"),
    leadId: v.id("leads"),
    date: v.string(),
    timeWindow: v.string(),
    status: v.union(
      v.literal("given"),
      v.literal("refused"),
      v.literal("held"),
      v.literal("na"),
    ),
    note: v.optional(v.string()),
    prnReason: v.optional(v.string()),
    refusalReason: v.optional(refusalReasonValidator),
    // Tell the nurse about this refusal
    notifyRn: v.optional(v.boolean()),
    // Required to chart a dose that is already charted (a MAR correction)
    correctionReason: v.optional(v.string()),
    // Controlled substance given: a second eMAR-trained staff member and their own 4-digit PIN
    witnessId: v.optional(v.id("users")),
    witnessPin: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ ok: true } | { ok: false; message: string; attemptsLeft?: number; lockedOut?: boolean }> => {
    const user = await requireStaffWithSession(ctx);
    await requireMedWriter(ctx, user);
    const lead = await requireResident(ctx, user, args.leadId);
    const med = await requireMedOf(ctx, args.medicationId, args.leadId);

    // Rule 2.3a: no dose on a stopped order (discontinued, not started yet, or past its end date)
    const stopped = orderStoppedOn(med, args.date);
    if (stopped) throw new ConvexError({ code: "ORDER_STOPPED", message: stopped });

    // Rule 2.3b: the same scheduled dose can't be charted twice; changing it needs a correction reason
    const existing = await ctx.db
      .query("med_administrations")
      .withIndex("by_lead_and_date", (q) =>
        q.eq("leadId", args.leadId).eq("date", args.date),
      )
      .filter((q) =>
        q.and(
          q.eq(q.field("medicationId"), args.medicationId),
          q.eq(q.field("timeWindow"), args.timeWindow),
        ),
      )
      .unique();
    const correctionReason = args.correctionReason?.trim() || undefined;
    const alreadyCharted = !!existing && existing.status !== "pending";
    if (alreadyCharted && !correctionReason) {
      throw new ConvexError({
        code: "ALREADY_CHARTED",
        message: `This dose is already charted as ${existing!.status}. Give a reason to correct it.`,
        currentStatus: existing!.status,
      });
    }
    if (alreadyCharted && correctionReason!.length < MIN_CORRECTION_REASON) {
      throw new ConvexError({ code: "BAD_REQUEST", message: `Explain the correction in at least ${MIN_CORRECTION_REASON} characters.` });
    }

    // Old clients send no reason code; only enforce the eMAR rules when the Med Pass sends them
    if (args.refusalReason !== undefined || lead.medAssistanceLevel) {
      const blocker = doseBlocker({
        level: lead.medAssistanceLevel, familyWaiverOnFile: !!lead.familyWaiverOnFile,
        status: args.status, note: args.note,
        refusalReason: args.status === "refused" ? args.refusalReason : undefined,
      });
      if (blocker) throw new ConvexError({ message: blocker, code: "BAD_REQUEST" });
    }

    // Rule 2.5: a controlled substance given needs a second staff witness who enters their own PIN.
    // A wrong PIN is returned (not thrown) so the witness's failed-try count is kept; nothing is charted.
    let witness: { witnessedBy: Id<"users">; witnessedByName: string } | null = null;
    if (med.isControlled && args.status === "given") {
      const check = await verifyWitness(ctx, user, lead, args.witnessId, args.witnessPin);
      if (!check.ok) return check;
      witness = { witnessedBy: check.witness._id, witnessedByName: check.witness.name ?? check.witness.email ?? "Staff" };
    }

    const refusal = args.status === "refused" ? { refusalReason: args.refusalReason, rnNotified: args.notifyRn || undefined } : { refusalReason: undefined, rnNotified: undefined };
    if (args.status === "refused" && args.notifyRn) {
      await notifyClinicalStaff(ctx, lead.locationId, {
        title: `Medication refused: ${lead.firstName} ${lead.lastName}`,
        body: `${med.name} ${med.dose} (${args.timeWindow}) refused: ${args.refusalReason ? REFUSAL_REASONS[args.refusalReason] : "no reason"}${args.note ? `. ${args.note}` : ""}`,
        leadId: lead._id, roles: NURSE_ROLES,
      });
    }

    const now = new Date().toISOString();
    // Keep the on-hand supply count in sync with doses actually given
    const wasGiven = existing?.status === "given";
    const isGiven = args.status === "given";
    if (wasGiven !== isGiven) await adjustSupply(ctx, args.medicationId, isGiven ? -1 : 1);
    const witnessFields = witness ?? { witnessedBy: undefined, witnessedByName: undefined };
    if (existing) {
      // Re-recording a PRN dose resets its effectiveness follow-up
      const resetFollowUp = existing.status !== args.status
        ? { prnEffectiveness: undefined, prnFollowUpNote: undefined, prnFollowUpAt: undefined, prnFollowUpBy: undefined }
        : {};
      await ctx.db.patch(existing._id, {
        ...resetFollowUp,
        ...refusal,
        ...witnessFields,
        status: args.status,
        note: args.note,
        prnReason: args.prnReason,
        administeredAt: args.status === "given" ? now : undefined,
        administeredBy: user._id,
        correctionReason: alreadyCharted ? correctionReason : undefined,
      });
      // Changing a charted dose is a MAR correction surveyors expect to see
      if (alreadyCharted) {
        await logAction(ctx, {
          action: "mar.correction", resourceType: "medication", resourceId: existing._id,
          resourceLabel: `${med.name} ${med.dose}`,
          description: `Corrected ${args.date} ${args.timeWindow} dose from ${existing.status} to ${args.status}: ${correctionReason!.slice(0, 300)}`,
          before: { status: existing.status, administeredAt: existing.administeredAt ?? null, note: existing.note ?? null },
          after: { status: args.status, note: args.note ?? null, reason: correctionReason!.slice(0, 500) },
          leadId: args.leadId,
        });
      }
    } else {
      await ctx.db.insert("med_administrations", {
        medicationId: args.medicationId,
        leadId: args.leadId,
        date: args.date,
        timeWindow: args.timeWindow,
        status: args.status,
        note: args.note,
        prnReason: args.prnReason,
        ...refusal,
        ...(witness ?? {}),
        administeredAt: args.status === "given" ? now : undefined,
        administeredBy: user._id,
      });
    }
    if (witness) {
      await logAction(ctx, {
        action: "mar.controlled_given", resourceType: "medication", resourceId: med._id,
        resourceLabel: `${med.name} ${med.dose}`,
        description: `Controlled dose ${args.date} ${args.timeWindow} given by ${user.name ?? "staff"}, witnessed by ${witness.witnessedByName}`,
        after: { givenBy: user._id, witnessedBy: witness.witnessedBy }, leadId: args.leadId,
      });
    }
    return { ok: true };
  },
});

/** Staff at this resident's community who can witness a controlled dose (never the person asking). */
export const witnessOptions = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await staffWithSession(ctx);
    if (!user) return [];
    const lead = await residentFor(ctx, user, args.leadId);
    if (!lead) return [];
    return witnessCandidates(ctx, user, lead);
  },
});

export const undoAdministration = mutation({
  args: {
    medicationId: v.id("medications"),
    leadId: v.id("leads"),
    date: v.string(),
    timeWindow: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireStaffWithSession(ctx);
    await requireMedWriter(ctx, user);
    await requireResident(ctx, user, args.leadId);
    await requireMedOf(ctx, args.medicationId, args.leadId);
    const existing = await ctx.db
      .query("med_administrations")
      .withIndex("by_lead_and_date", (q) =>
        q.eq("leadId", args.leadId).eq("date", args.date),
      )
      .filter((q) =>
        q.and(
          q.eq(q.field("medicationId"), args.medicationId),
          q.eq(q.field("timeWindow"), args.timeWindow),
        ),
      )
      .unique();
    if (existing) {
      if (existing.status === "given") await adjustSupply(ctx, args.medicationId, 1);
      await ctx.db.delete(existing._id);
      const med = await ctx.db.get(args.medicationId);
      await logAction(ctx, {
        action: "mar.undo", resourceType: "medication", resourceId: existing._id,
        resourceLabel: med ? `${med.name} ${med.dose}` : undefined,
        description: `Removed ${existing.status} entry for ${args.date} ${args.timeWindow} dose`,
        before: { status: existing.status, administeredAt: existing.administeredAt ?? null, note: existing.note ?? null },
        leadId: args.leadId,
      });
    }
  },
});

/** Summary counts for dashboard KPI */
export const getDailyPassSummary = query({
  args: { date: v.string(), tzOffsetMinutes: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const user = await staffWithSession(ctx);
    if (!user) return { totalDue: 0, totalGiven: 0, overdue: 0, dueNow: 0, pending: 0 };
    const residents = await ctx.db
      .query("leads")
      .collect()
      .then((l) => l.filter((r) => r.stage === "moved_in" && inScope(user, r)));

    const leadIds = new Set(residents.map((r) => r._id));
    const tz = args.tzOffsetMinutes ?? 0;
    const bounds = localDayBounds(args.date, tz);
    const [allMeds, allAdmins, leaves] = await Promise.all([
      ctx.db.query("medications").collect(),
      ctx.db
        .query("med_administrations")
        .withIndex("by_date", (q) => q.eq("date", args.date))
        .collect(),
      leavesDuring(ctx, residents, bounds.start, bounds.end),
    ]);

    const activeMeds = allMeds.filter((m) => m.isActive && leadIds.has(m.leadId));
    const tallies = tallyDoses(activeMeds, allAdmins, args.date, (med, tw) => {
      const at = windowInstant(args.date, tw, tz);
      return !!at && (leaves.get(med.leadId) ?? []).some((l) => awayAt(l, at));
    });
    // Same due/overdue rule as the dashboard tile, using the staff member's local clock
    const s = summarizePass(tallies, minutesIntoDayAt(args.date, Date.now(), tz));
    return { totalDue: s.scheduled, totalGiven: s.given, overdue: s.overdue, dueNow: s.dueNow, pending: s.waiting };
  },
});

/** History for a resident — last 30 days */
export const getMedHistory = query({
  args: { leadId: v.id("leads"), days: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const user = await staffWithSession(ctx);
    if (!user || !(await residentFor(ctx, user, args.leadId))) return [];
    const days = args.days ?? 30;
    const from = new Date();
    from.setDate(from.getDate() - days);
    const fromStr = from.toISOString().slice(0, 10);

    const admins = await ctx.db
      .query("med_administrations")
      .withIndex("by_lead_and_date", (q) =>
        q.eq("leadId", args.leadId).gte("date", fromStr),
      )
      .collect();

    const medIds = [...new Set(admins.map((a) => a.medicationId))];
    const meds = await Promise.all(medIds.map((id) => ctx.db.get(id)));
    const medMap = new Map(meds.filter(Boolean).map((m) => [m!._id, m!]));

    return admins.map((a) => ({
      ...a,
      medicationName: medMap.get(a.medicationId)?.name ?? "Unknown",
    }));
  },
});
