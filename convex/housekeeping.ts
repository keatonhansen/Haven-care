import { opsQuery as query, opsMutation as mutation } from "./residentServer";
import { v, ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, isCorporate, canAccessLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { effectivePlan, isCleaningDue, validateDays, weekdayOf, type CleaningFrequency } from "./housekeepingLogic.ts";

const kindValidator = v.union(v.literal("cleaning"), v.literal("laundry"));
const frequencyValidator = v.union(v.literal("daily"), v.literal("twice_weekly"), v.literal("weekly"));

// Roles allowed to change a resident's cleaning plan or laundry service
const PLAN_EDITORS = new Set(["corporate", "admin", "housekeeper", "nursing"]);
// Hard cap keeps the board query bounded even for corporate's all-community view
const MAX_RESIDENTS = 500;

async function requireStaff(ctx: QueryCtx | MutationCtx): Promise<Doc<"users">> {
  const user = await getCurrentUser(ctx);
  if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  // Family members sign in too, but have no staff role
  if (!user.role) throw new ConvexError({ message: "Staff access only", code: "FORBIDDEN" });
  return user;
}

async function getResident(ctx: MutationCtx, user: Doc<"users">, leadId: Id<"leads">) {
  const lead = await ctx.db.get(leadId);
  if (!lead) throw new ConvexError({ message: "Resident not found", code: "NOT_FOUND" });
  if (!canAccessLocation(user, lead.locationId)) {
    throw new ConvexError({ message: "This resident is at another community", code: "FORBIDDEN" });
  }
  if (lead.stage !== "moved_in") {
    throw new ConvexError({ message: "Only current residents have housekeeping", code: "BAD_REQUEST" });
  }
  return lead;
}

function checkDate(date: string) {
  try {
    weekdayOf(date);
  } catch {
    throw new ConvexError({ message: "Date must be YYYY-MM-DD", code: "BAD_REQUEST" });
  }
}

type TaskLog = {
  status: "done" | "skipped";
  skipReason: string | null;
  completedByName: string;
  completedAt: string;
};

export type BoardRow = {
  leadId: Id<"leads">;
  residentName: string;
  unitNumber: string | null;
  careLevel: string | null;
  frequency: CleaningFrequency;
  cleaningDays: number[];
  laundryDay: number;
  planNotes: string | null;
  isCustomPlan: boolean;
  laundryService: boolean;
  cleaningDue: boolean;
  laundryDue: boolean;
  cleaning: TaskLog | null;
  laundry: TaskLog | null;
};

/** Every current resident's cleaning and laundry for one calendar day. */
export const board = query({
  args: { date: v.string(), locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args): Promise<BoardRow[]> => {
    const user = await getCurrentUser(ctx);
    if (!user || !user.role) return [];
    checkDate(args.date);
    const weekday = weekdayOf(args.date);

    if (args.locationId && !canAccessLocation(user, args.locationId)) return [];
    // A requested community narrows corporate's all-community view (used by the section planner)
    const corporate = isCorporate(user) && !args.locationId;
    const locationId = args.locationId ?? user.locationId;
    if (!corporate && !locationId) return [];

    const [residents, schedules, logs] = await Promise.all([
      corporate
        ? ctx.db.query("leads").withIndex("by_stage", (q) => q.eq("stage", "moved_in")).take(MAX_RESIDENTS)
        : ctx.db
            .query("leads")
            .withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "moved_in"))
            .take(MAX_RESIDENTS),
      corporate
        ? ctx.db.query("housekeeping_schedules").take(MAX_RESIDENTS * 2)
        : ctx.db.query("housekeeping_schedules").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(MAX_RESIDENTS * 2),
      corporate
        ? ctx.db.query("housekeeping_logs").withIndex("by_date", (q) => q.eq("date", args.date)).take(MAX_RESIDENTS * 2)
        : ctx.db
            .query("housekeeping_logs")
            .withIndex("by_location_and_date", (q) => q.eq("locationId", locationId).eq("date", args.date))
            .take(MAX_RESIDENTS * 2),
    ]);

    const scheduleByLead = new Map(schedules.map((s) => [s.leadId, s]));
    const logByKey = new Map(logs.map((l) => [`${l.leadId}:${l.kind}`, l]));

    // Look up each staff member once rather than per log
    const staffIds = [...new Set(logs.map((l) => l.completedBy))];
    const staff = await Promise.all(staffIds.map((id) => ctx.db.get(id)));
    const names = new Map(staff.flatMap((s) => (s ? [[s._id, s.name ?? s.email ?? "Staff"] as const] : [])));
    const toTaskLog = (l: Doc<"housekeeping_logs"> | undefined): TaskLog | null =>
      l
        ? {
            status: l.status,
            skipReason: l.skipReason ?? null,
            completedByName: names.get(l.completedBy) ?? "Staff",
            completedAt: l.completedAt,
          }
        : null;

    const rows = residents.map((r): BoardRow => {
      const custom = scheduleByLead.get(r._id);
      const plan = effectivePlan(custom, r._id, r.careLevel);
      const laundryService = r.laundryService ?? false;
      return {
        leadId: r._id,
        residentName: `${r.firstName} ${r.lastName}`.trim(),
        unitNumber: r.unitNumber ?? null,
        careLevel: r.careLevel ?? null,
        ...plan,
        planNotes: custom?.notes ?? null,
        isCustomPlan: !!custom,
        laundryService,
        cleaningDue: isCleaningDue(plan, weekday),
        laundryDue: laundryService && plan.laundryDay === weekday,
        cleaning: toTaskLog(logByKey.get(`${r._id}:cleaning`)),
        laundry: toTaskLog(logByKey.get(`${r._id}:laundry`)),
      };
    });

    // Sort by apartment so the list matches the housekeeper's walking route
    return rows.sort((a, b) =>
      (a.unitNumber ?? "~").localeCompare(b.unitNumber ?? "~", undefined, { numeric: true }) ||
      a.residentName.localeCompare(b.residentName),
    );
  },
});

/** Mark a room cleaned / laundry done, or skipped with a reason. Re-marking replaces the entry. */
export const markTask = mutation({
  args: {
    leadId: v.id("leads"),
    date: v.string(),
    kind: kindValidator,
    status: v.union(v.literal("done"), v.literal("skipped")),
    skipReason: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<null> => {
    const user = await requireStaff(ctx);
    checkDate(args.date);
    const lead = await getResident(ctx, user, args.leadId);
    const skipReason = args.skipReason?.trim();
    if (args.status === "skipped" && !skipReason) {
      throw new ConvexError({ message: "Add a reason for skipping", code: "BAD_REQUEST" });
    }

    const existing = await ctx.db
      .query("housekeeping_logs")
      .withIndex("by_lead_and_date", (q) => q.eq("leadId", lead._id).eq("date", args.date))
      .filter((q) => q.eq(q.field("kind"), args.kind))
      .first();
    const entry = {
      status: args.status,
      skipReason: args.status === "skipped" ? skipReason : undefined,
      completedBy: user._id,
      completedAt: new Date().toISOString(),
    };
    if (existing) {
      await ctx.db.patch(existing._id, entry);
    } else {
      await ctx.db.insert("housekeeping_logs", {
        leadId: lead._id,
        locationId: lead.locationId,
        date: args.date,
        kind: args.kind,
        ...entry,
      });
    }

    const what = args.kind === "cleaning" ? "Room cleaning" : "Laundry";
    await logAction(ctx, {
      action: `housekeeping.${args.kind}.${args.status}`,
      resourceType: "housekeeping",
      resourceLabel: lead.unitNumber ? `Apt ${lead.unitNumber}` : `${lead.firstName} ${lead.lastName}`,
      description: `${what} ${args.status === "done" ? "done" : `skipped (${skipReason})`} for ${lead.firstName} ${lead.lastName} on ${args.date}`,
      leadId: lead._id,
    });
    return null;
  },
});

/** Undo a mark made by mistake. */
export const undoTask = mutation({
  args: { leadId: v.id("leads"), date: v.string(), kind: kindValidator },
  handler: async (ctx, args): Promise<null> => {
    const user = await requireStaff(ctx);
    const lead = await getResident(ctx, user, args.leadId);
    const existing = await ctx.db
      .query("housekeeping_logs")
      .withIndex("by_lead_and_date", (q) => q.eq("leadId", lead._id).eq("date", args.date))
      .filter((q) => q.eq(q.field("kind"), args.kind))
      .first();
    if (existing) await ctx.db.delete(existing._id);
    return null;
  },
});

/** Set a resident's cleaning plan and laundry service. */
export const setPlan = mutation({
  args: {
    leadId: v.id("leads"),
    frequency: frequencyValidator,
    cleaningDays: v.array(v.number()),
    laundryService: v.boolean(),
    laundryDay: v.number(),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<null> => {
    const user = await requireStaff(ctx);
    if (!PLAN_EDITORS.has(user.role ?? "")) {
      throw new ConvexError({ message: "Only housekeeping leads, nurses or admins can change plans", code: "FORBIDDEN" });
    }
    const lead = await getResident(ctx, user, args.leadId);
    const cleaningDays = args.frequency === "daily" ? [0, 1, 2, 3, 4, 5, 6] : [...new Set(args.cleaningDays)].sort((a, b) => a - b);
    const problem = validateDays(args.frequency, cleaningDays);
    if (problem && args.frequency !== "daily") throw new ConvexError({ message: problem, code: "BAD_REQUEST" });
    if (!Number.isInteger(args.laundryDay) || args.laundryDay < 0 || args.laundryDay > 6) {
      throw new ConvexError({ message: "Choose a laundry day", code: "BAD_REQUEST" });
    }

    const plan = {
      frequency: args.frequency,
      cleaningDays,
      laundryDay: args.laundryDay,
      notes: args.notes?.trim() || undefined,
      updatedBy: user._id,
    };
    const existing = await ctx.db
      .query("housekeeping_schedules")
      .withIndex("by_lead", (q) => q.eq("leadId", lead._id))
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, plan);
    } else {
      await ctx.db.insert("housekeeping_schedules", { leadId: lead._id, locationId: lead.locationId, ...plan });
    }
    // Laundry service lives on the resident so move-in workflows keep using it
    if ((lead.laundryService ?? false) !== args.laundryService) {
      await ctx.db.patch(lead._id, { laundryService: args.laundryService });
    }

    await logAction(ctx, {
      action: "housekeeping.plan.update",
      resourceType: "housekeeping",
      resourceLabel: `${lead.firstName} ${lead.lastName}`,
      description: `Updated cleaning plan for ${lead.firstName} ${lead.lastName} (${args.frequency.replace("_", " ")}, laundry ${args.laundryService ? "on" : "off"})`,
      after: { frequency: args.frequency, cleaningDays, laundryService: args.laundryService, laundryDay: args.laundryDay },
      leadId: lead._id,
    });
    return null;
  },
});
