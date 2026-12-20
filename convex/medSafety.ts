import { query, mutation } from "./_generated/server";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, isCorporate, getCurrentUser } from "./locationScope.ts";
import { notifyClinicalStaff } from "./physicianOrders.ts";
import { requireLevel, can } from "./permissionGuard.ts";
import { adjustSupply } from "./refills.ts";
import { logAction } from "./auditLog.ts";

const SUPERVISOR_ROLES = new Set(["admin", "nursing", "clinical"]);
const MAX_RANGE_DAYS = 14;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

async function requireMedSafetyUser(ctx: QueryCtx | MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  await requireLevel(ctx, user, "med_safety", "edit", "You don't have access to pharmacy orders");
  return user;
}

const shiftValidator = v.union(v.literal("day"), v.literal("evening"), v.literal("night"));
const effectivenessValidator = v.union(v.literal("effective"), v.literal("partial"), v.literal("not_effective"));

/** Moved-in residents the user can see (corporate: all locations) */
async function accessibleResidents(ctx: QueryCtx | MutationCtx, user: Doc<"users">) {
  if (isCorporate(user)) {
    return ctx.db.query("leads").withIndex("by_stage", (q) => q.eq("stage", "moved_in")).take(1000);
  }
  if (!user.locationId) return [];
  const locationId = user.locationId;
  return ctx.db
    .query("leads")
    .withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "moved_in"))
    .take(1000);
}

async function getAccessibleMed(ctx: QueryCtx | MutationCtx, user: Doc<"users">, id: Id<"medications">) {
  const med = await ctx.db.get(id);
  const lead = med ? await ctx.db.get(med.leadId) : null;
  if (!med || !lead || !canAccessLocation(user, lead.locationId)) {
    throw new ConvexError({ message: "Medication not found", code: "NOT_FOUND" });
  }
  return { med, lead };
}

const residentName = (lead: Doc<"leads">) => `${lead.firstName} ${lead.lastName}`;

function daysBetween(start: string, end: string) {
  const out: string[] = [];
  const d = new Date(`${start}T00:00:00Z`);
  const last = new Date(`${end}T00:00:00Z`);
  while (d <= last && out.length <= MAX_RANGE_DAYS) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

// ─── Dose compliance (missed / late) ──────────────────────────────────────────

/**
 * Every scheduled dose in a date range with its administration record.
 * Late/missed classification happens on the client so it uses the user's local time.
 */
export const getDoseCompliance = query({
  args: { startDate: v.string(), endDate: v.string() },
  handler: async (ctx, args) => {
    const user = await requireMedSafetyUser(ctx);
    if (!DATE_RE.test(args.startDate) || !DATE_RE.test(args.endDate) || args.startDate > args.endDate) {
      throw new ConvexError({ message: "Invalid date range", code: "BAD_REQUEST" });
    }
    const dates = daysBetween(args.startDate, args.endDate);
    if (dates.length > MAX_RANGE_DAYS) {
      throw new ConvexError({ message: `Pick a range of ${MAX_RANGE_DAYS} days or less`, code: "BAD_REQUEST" });
    }

    const residents = await accessibleResidents(ctx, user);
    const residentMap = new Map(residents.map((r) => [r._id, r]));
    const [medLists, admins] = await Promise.all([
      Promise.all(residents.map((r) =>
        ctx.db.query("medications").withIndex("by_lead_and_active", (q) => q.eq("leadId", r._id).eq("isActive", true)).take(100),
      )),
      ctx.db
        .query("med_administrations")
        .withIndex("by_date", (q) => q.gte("date", args.startDate).lte("date", args.endDate))
        .take(8000),
    ]);
    const meds = medLists.flat();
    const medMap = new Map(meds.map((m) => [m._id, m]));
    const adminMap = new Map(admins.map((a) => [`${a.date}|${a.medicationId}|${a.timeWindow}`, a]));

    const doses = [];
    for (const date of dates) {
      for (const med of meds) {
        if (med.type !== "scheduled") continue;
        if (med.startDate && med.startDate > date) continue;
        if (med.endDate && med.endDate < date) continue;
        const lead = residentMap.get(med.leadId);
        if (!lead) continue;
        for (const tw of med.timeWindows) {
          const admin = adminMap.get(`${date}|${med._id}|${tw}`);
          doses.push({
            date,
            timeWindow: tw,
            leadId: lead._id,
            residentName: residentName(lead),
            unitNumber: lead.unitNumber ?? null,
            locationId: lead.locationId ?? null,
            medicationId: med._id,
            medName: med.name,
            dose: med.dose,
            isControlled: !!med.isControlled,
            status: admin?.status ?? null,
            administeredAt: admin?.administeredAt ?? null,
            note: admin?.note ?? null,
          });
        }
      }
    }

    const prnDoses = admins
      .filter((a) => a.timeWindow === "prn" && a.status === "given" && residentMap.has(a.leadId))
      .map((a) => ({
        _id: a._id,
        leadId: a.leadId,
        locationId: residentMap.get(a.leadId)?.locationId ?? null,
        medName: medMap.get(a.medicationId)?.name ?? "Medication",
        effectiveness: a.prnEffectiveness ?? null,
      }));

    return { doses, prnDoses };
  },
});

// ─── PRN effectiveness follow-up ──────────────────────────────────────────────

/** PRN doses given on the passed days that still need an effectiveness check */
export const listPrnFollowUps = query({
  args: { dates: v.array(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireMedSafetyUser(ctx);
    const dates = args.dates.filter((d) => DATE_RE.test(d)).slice(0, 3);
    const perDay = await Promise.all(
      dates.map((date) => ctx.db.query("med_administrations").withIndex("by_date", (q) => q.eq("date", date)).take(2000)),
    );
    const pending = perDay.flat().filter((a) => a.timeWindow === "prn" && a.status === "given" && !a.prnEffectiveness);

    const rows = await Promise.all(
      pending.map(async (a) => {
        const [lead, med] = await Promise.all([ctx.db.get(a.leadId), ctx.db.get(a.medicationId)]);
        if (!lead || !canAccessLocation(user, lead.locationId)) return null;
        return {
          _id: a._id,
          leadId: a.leadId,
          residentName: residentName(lead),
          unitNumber: lead.unitNumber ?? null,
          medName: med?.name ?? "Medication",
          dose: med?.dose ?? "",
          prnReason: a.prnReason ?? null,
          administeredAt: a.administeredAt ?? null,
        };
      }),
    );
    return rows
      .filter((r) => r !== null)
      .sort((a, b) => (a.administeredAt ?? "").localeCompare(b.administeredAt ?? ""));
  },
});

export const recordPrnFollowUp = mutation({
  args: {
    administrationId: v.id("med_administrations"),
    effectiveness: effectivenessValidator,
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireMedSafetyUser(ctx);
    const admin = await ctx.db.get(args.administrationId);
    const lead = admin ? await ctx.db.get(admin.leadId) : null;
    if (!admin || !lead || !canAccessLocation(user, lead.locationId)) {
      throw new ConvexError({ message: "Dose not found", code: "NOT_FOUND" });
    }
    if (admin.timeWindow !== "prn" || admin.status !== "given") {
      throw new ConvexError({ message: "Only given PRN doses need a follow-up", code: "BAD_REQUEST" });
    }
    const note = args.note?.trim() || undefined;
    if (args.effectiveness === "not_effective" && !note) {
      throw new ConvexError({ message: "Describe what happened when the dose did not work", code: "BAD_REQUEST" });
    }
    await ctx.db.patch(admin._id, {
      prnEffectiveness: args.effectiveness,
      prnFollowUpNote: note,
      prnFollowUpAt: new Date().toISOString(),
      prnFollowUpBy: user._id,
    });
    if (args.effectiveness === "not_effective") {
      const med = await ctx.db.get(admin.medicationId);
      await notifyClinicalStaff(ctx, lead.locationId, {
        title: "PRN not effective",
        body: `${med?.name ?? "A PRN medication"} did not help ${residentName(lead)}. ${note ?? ""}`.trim(),
        leadId: lead._id,
        roles: SUPERVISOR_ROLES,
      });
    }
  },
});

// ─── Controlled substance counts ──────────────────────────────────────────────

export const setControlled = mutation({
  args: { medicationId: v.id("medications"), isControlled: v.boolean() },
  handler: async (ctx, args) => {
    const user = await requireMedSafetyUser(ctx);
    const { med } = await getAccessibleMed(ctx, user, args.medicationId);
    await ctx.db.patch(med._id, { isControlled: args.isControlled });
  },
});

/** Active controlled meds with their latest count */
export const listControlled = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireMedSafetyUser(ctx);
    const residents = await accessibleResidents(ctx, user);
    const medLists = await Promise.all(
      residents.map((r) =>
        ctx.db.query("medications").withIndex("by_lead_and_active", (q) => q.eq("leadId", r._id).eq("isActive", true)).take(100),
      ),
    );
    const residentMap = new Map(residents.map((r) => [r._id, r]));
    const controlled = medLists.flat().filter((m) => m.isControlled);
    return Promise.all(
      controlled.map(async (med) => {
        const lead = residentMap.get(med.leadId);
        const lastCount = await ctx.db
          .query("controlled_counts")
          .withIndex("by_medication", (q) => q.eq("medicationId", med._id))
          .order("desc")
          .first();
        return {
          medicationId: med._id,
          leadId: med.leadId,
          residentName: lead ? residentName(lead) : "Unknown resident",
          unitNumber: lead?.unitNumber ?? null,
          locationId: lead?.locationId ?? null,
          medName: med.name,
          dose: med.dose,
          dosesRemaining: med.dosesRemaining ?? null,
          lastCount: lastCount
            ? {
                countedAt: lastCount.countedAt,
                shift: lastCount.shift,
                actualCount: lastCount.actualCount,
                expectedCount: lastCount.expectedCount,
                status: lastCount.status,
              }
            : null,
        };
      }),
    );
  },
});

export const recordCount = mutation({
  args: {
    medicationId: v.id("medications"),
    shift: shiftValidator,
    actualCount: v.number(),
    witnessName: v.optional(v.string()),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireMedSafetyUser(ctx);
    const { med, lead } = await getAccessibleMed(ctx, user, args.medicationId);
    if (!med.isControlled) throw new ConvexError({ message: "This is not a controlled medication", code: "BAD_REQUEST" });
    if (!Number.isInteger(args.actualCount) || args.actualCount < 0) {
      throw new ConvexError({ message: "Enter a whole number", code: "BAD_REQUEST" });
    }
    const witnessName = args.witnessName?.trim() || undefined;
    if (!witnessName) throw new ConvexError({ message: "A witness is required for controlled counts", code: "BAD_REQUEST" });

    // First count establishes the baseline when supply wasn't tracked yet
    const expectedCount = med.dosesRemaining ?? args.actualCount;
    const isDiscrepancy = expectedCount !== args.actualCount;
    const note = args.note?.trim() || undefined;
    if (isDiscrepancy && !note) {
      throw new ConvexError({ message: "Explain the count difference before saving", code: "BAD_REQUEST" });
    }

    const id = await ctx.db.insert("controlled_counts", {
      medicationId: med._id,
      leadId: med.leadId,
      locationId: lead.locationId,
      shift: args.shift,
      expectedCount,
      actualCount: args.actualCount,
      countedBy: user._id,
      witnessName,
      note,
      countedAt: new Date().toISOString(),
      status: isDiscrepancy ? "discrepancy" : "ok",
    });

    if (med.dosesRemaining === undefined) {
      await ctx.db.patch(med._id, { dosesRemaining: args.actualCount });
      await adjustSupply(ctx, med._id, 0);
    }
    if (isDiscrepancy) {
      await notifyClinicalStaff(ctx, lead.locationId, {
        title: "Controlled substance count discrepancy",
        body: `${med.name} ${med.dose} for ${residentName(lead)}: expected ${expectedCount}, counted ${args.actualCount}.`,
        leadId: lead._id,
        roles: SUPERVISOR_ROLES,
      });
      await logAction(ctx, {
        action: "controlled.discrepancy", resourceType: "medication", resourceId: id, resourceLabel: `${med.name} ${med.dose}`,
        description: `Count discrepancy: expected ${expectedCount}, counted ${args.actualCount} (witness ${witnessName})`,
        after: { expectedCount, actualCount: args.actualCount, note }, leadId: lead._id,
      });
    }
    return { id, isDiscrepancy, expectedCount };
  },
});

export const listDiscrepancies = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireMedSafetyUser(ctx);
    const [open, resolved] = await Promise.all([
      ctx.db.query("controlled_counts").withIndex("by_status", (q) => q.eq("status", "discrepancy")).order("desc").take(100),
      ctx.db.query("controlled_counts").withIndex("by_status", (q) => q.eq("status", "resolved")).order("desc").take(20),
    ]);
    const visible = [...open, ...resolved].filter((c) => canAccessLocation(user, c.locationId));
    return Promise.all(
      visible.map(async (c) => {
        const [lead, med, counter, resolver] = await Promise.all([
          ctx.db.get(c.leadId),
          ctx.db.get(c.medicationId),
          ctx.db.get(c.countedBy),
          c.resolvedBy ? ctx.db.get(c.resolvedBy) : null,
        ]);
        return {
          ...c,
          residentName: lead ? residentName(lead) : "Unknown resident",
          medName: med ? `${med.name} ${med.dose}` : "Medication",
          countedByName: counter?.name ?? "Staff",
          resolvedByName: resolver?.name ?? null,
        };
      }),
    );
  },
});

export const resolveDiscrepancy = mutation({
  args: { id: v.id("controlled_counts"), resolutionNote: v.string(), acceptActualCount: v.boolean() },
  handler: async (ctx, args) => {
    const user = await requireMedSafetyUser(ctx);
    if (!(await can(ctx, user, "med_safety", "manage"))) {
      throw new ConvexError({ message: "Only a nurse or administrator can resolve discrepancies", code: "FORBIDDEN" });
    }
    const count = await ctx.db.get(args.id);
    if (!count || !canAccessLocation(user, count.locationId)) {
      throw new ConvexError({ message: "Count not found", code: "NOT_FOUND" });
    }
    if (count.status !== "discrepancy") throw new ConvexError({ message: "Already resolved", code: "CONFLICT" });
    const resolutionNote = args.resolutionNote.trim();
    if (!resolutionNote) throw new ConvexError({ message: "Add a resolution note", code: "BAD_REQUEST" });

    await ctx.db.patch(count._id, {
      status: "resolved",
      resolvedBy: user._id,
      resolvedAt: new Date().toISOString(),
      resolutionNote,
    });
    if (args.acceptActualCount) {
      await ctx.db.patch(count.medicationId, { dosesRemaining: count.actualCount });
      await adjustSupply(ctx, count.medicationId, 0);
    }
    await logAction(ctx, {
      action: "controlled.resolve", resourceType: "medication", resourceId: count._id,
      description: `Resolved count discrepancy${args.acceptActualCount ? `, on-hand set to ${count.actualCount}` : ""}: ${resolutionNote}`,
      before: { status: "discrepancy" }, after: { status: "resolved", acceptActualCount: args.acceptActualCount }, leadId: count.leadId,
    });
  },
});
