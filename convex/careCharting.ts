import { query, mutation } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, isCorporate, canAccessLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import {
  DEFAULT_TASKS, POOR_INTAKE_PERCENT, SHIFTS, shiftBoundaryUtc, validateChart, validatePlanItem,
  type Shift,
} from "./careChartingLogic.ts";
import { leavesDuring, toAway, type AwayInfo } from "./residentLeaves.ts";
import { awayForShift } from "./residentLeavesLogic.ts";
import { can } from "./permissionGuard.ts";
import { flagSignificantChange } from "./significantChangeFlag.ts";
import type { Level } from "./permissionsLogic.ts";

export const shiftValidator = v.union(v.literal("day"), v.literal("evening"), v.literal("night"));
const typeValidator = v.union(
  v.literal("bathing"), v.literal("dressing"), v.literal("grooming"), v.literal("toileting"),
  v.literal("repositioning"), v.literal("meal"), v.literal("mobility"), v.literal("eating"),
  v.literal("skin"), v.literal("behavioral"), v.literal("other"),
);
const assistValidator = v.union(v.literal("independent"), v.literal("standby"), v.literal("one_assist"), v.literal("two_assist"));
const statusValidator = v.union(v.literal("done"), v.literal("refused"), v.literal("not_needed"));

// Hands-on caregivers chart; nurses and leadership also set up each resident's task list
export const MAX_RESIDENTS = 500;
export const MAX_TASKS_PER_RESIDENT = 40;

// Charting needs "edit" in care_charting; setting up each resident's task list needs "manage"
export async function requireRole(ctx: QueryCtx | MutationCtx, level: Level, what: string) {
  const user = await getCurrentUser(ctx);
  if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  if (!(await can(ctx, user, "care_charting", level))) throw new ConvexError({ message: `You can't ${what}`, code: "FORBIDDEN" });
  return user;
}

export async function getResident(ctx: QueryCtx | MutationCtx, user: Doc<"users">, leadId: Id<"leads">) {
  const lead = await ctx.db.get(leadId);
  if (!lead) throw new ConvexError({ message: "Resident not found", code: "NOT_FOUND" });
  if (!canAccessLocation(user, lead.locationId)) {
    throw new ConvexError({ message: "This resident is at another community", code: "FORBIDDEN" });
  }
  return lead;
}

export async function getTask(ctx: MutationCtx, user: Doc<"users">, taskId: Id<"care_tasks">) {
  const task = await ctx.db.get(taskId);
  if (!task) throw new ConvexError({ message: "Care task not found", code: "NOT_FOUND" });
  if (!canAccessLocation(user, task.locationId)) {
    throw new ConvexError({ message: "This resident is at another community", code: "FORBIDDEN" });
  }
  return task;
}

function cleanShifts(shifts: Shift[]): Shift[] {
  const set = new Set(shifts);
  const out = SHIFTS.filter((s) => set.has(s));
  if (out.length === 0) throw new ConvexError({ message: "Pick at least one shift", code: "BAD_REQUEST" });
  return out;
}

function checkDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ConvexError({ message: "Date must be YYYY-MM-DD", code: "BAD_REQUEST" });
}

/** Whether a task was on the care plan during a shift (added before it ended, not stopped before it began). */
export function taskExpected(task: Doc<"care_tasks">, shiftStartUtc: number, shiftEndUtc: number): boolean {
  if (task._creationTime >= shiftEndUtc) return false;
  if (!task.isActive) return !!task.deactivatedAt && Date.parse(task.deactivatedAt) > shiftStartUtc;
  return true;
}

/** Current residents in the caller's community (corporate sees all, or one location). */
export async function scopedResidents(ctx: QueryCtx, user: Doc<"users">, locationId?: Id<"locations">) {
  const loc = isCorporate(user) ? locationId : user.locationId;
  if (!isCorporate(user) && !loc) return [];
  return loc
    ? ctx.db.query("leads").withIndex("by_location_and_stage", (q) => q.eq("locationId", loc).eq("stage", "moved_in")).take(MAX_RESIDENTS)
    : ctx.db.query("leads").withIndex("by_stage", (q) => q.eq("stage", "moved_in")).take(MAX_RESIDENTS);
}

/** Each resident's active plan items plus their most recent resolved ones (resolved items still count for past shifts). */
export async function tasksFor(ctx: QueryCtx, leadIds: Id<"leads">[], includeResolved = true) {
  const lists = await Promise.all(
    leadIds.flatMap((id) => [
      ctx.db.query("care_tasks").withIndex("by_lead_and_isActive", (q) => q.eq("leadId", id).eq("isActive", true)).take(MAX_TASKS_PER_RESIDENT),
      ...(includeResolved
        ? [ctx.db.query("care_tasks").withIndex("by_lead_and_isActive", (q) => q.eq("leadId", id).eq("isActive", false)).order("desc").take(MAX_TASKS_PER_RESIDENT)]
        : []),
    ]),
  );
  return lists.flat();
}

// ─── Shift board ─────────────────────────────────────────────────────────────

export type ChartEntry = {
  status: Doc<"care_charts">["status"];
  reason: string | null;
  mealPercent: number | null;
  note: string | null;
  chartedByName: string;
  chartedAt: string;
};

export type BoardTask = Pick<Doc<"care_tasks">, "_id" | "type" | "label" | "assistLevel" | "instructions" | "goal" | "frequency"> & {
  chart: ChartEntry | null;
};

export type BoardResident = {
  leadId: Id<"leads">;
  residentName: string;
  unitNumber: string | null;
  careLevel: string | null;
  mobilityAids: string | null;
  totalTasks: number; // active tasks on any shift, so empty plans can be spotted
  tasks: BoardTask[];
  /** Set when the resident was out of the building (hospital, leave) during this shift */
  away: AwayInfo | null;
};

/** Every current resident with the care tasks due on one shift and what's been charted. */
export const shiftBoard = query({
  args: { date: v.string(), shift: shiftValidator, tzOffsetMinutes: v.optional(v.number()) },
  handler: async (ctx, args): Promise<BoardResident[]> => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "care_charting", "edit"))) return [];
    checkDate(args.date);

    const residents = await scopedResidents(ctx, user);
    const loc = isCorporate(user) ? undefined : user.locationId;
    const tz = args.tzOffsetMinutes ?? 0;
    const startMs = shiftBoundaryUtc(args.date, args.shift, "start", tz);
    const endMs = shiftBoundaryUtc(args.date, args.shift, "end", tz);
    const shiftStart = new Date(startMs).toISOString();
    const shiftEnd = new Date(endMs).toISOString();
    const [tasks, charts, leaves] = await Promise.all([
      tasksFor(ctx, residents.map((r) => r._id), false),
      loc
        ? ctx.db.query("care_charts").withIndex("by_location_and_date_and_shift", (q) => q.eq("locationId", loc).eq("date", args.date).eq("shift", args.shift)).take(5000)
        : ctx.db.query("care_charts").withIndex("by_date_and_shift", (q) => q.eq("date", args.date).eq("shift", args.shift)).take(5000),
      leavesDuring(ctx, residents, shiftStart, shiftEnd),
    ]);

    const staffIds = [...new Set(charts.map((c) => c.chartedBy))];
    const staff = await Promise.all(staffIds.map((id) => ctx.db.get(id)));
    const names = new Map(staff.flatMap((s) => (s ? [[s._id, s.name ?? s.email ?? "Staff"] as const] : [])));
    const chartByTask = new Map(charts.map((c) => [c.taskId, c]));

    const rows = residents.map((r): BoardResident => {
      const mine = tasks.filter((t) => t.leadId === r._id && t.isActive);
      const leave = leaves.get(r._id)?.find((l) => awayForShift(l, startMs, endMs));
      return {
        away: leave ? toAway(leave) : null,
        leadId: r._id,
        residentName: `${r.firstName} ${r.lastName}`.trim(),
        unitNumber: r.unitNumber ?? null,
        careLevel: r.careLevel ?? null,
        mobilityAids: r.mobilityAids ?? null,
        totalTasks: mine.length,
        tasks: mine
          .filter((t) => t.shifts.includes(args.shift))
          .map((t) => {
            const c = chartByTask.get(t._id);
            return {
              _id: t._id, type: t.type, label: t.label, assistLevel: t.assistLevel, instructions: t.instructions,
              goal: t.goal, frequency: t.frequency,
              chart: c
                ? {
                    status: c.status, reason: c.reason ?? null, mealPercent: c.mealPercent ?? null, note: c.note ?? null,
                    chartedByName: names.get(c.chartedBy) ?? "Staff", chartedAt: c.chartedAt,
                  }
                : null,
            };
          }),
      };
    });
    return rows.sort((a, b) =>
      (a.unitNumber ?? "~").localeCompare(b.unitNumber ?? "~", undefined, { numeric: true }) || a.residentName.localeCompare(b.residentName),
    );
  },
});

// ─── Charting ────────────────────────────────────────────────────────────────

export const chart = mutation({
  args: {
    taskId: v.id("care_tasks"),
    date: v.string(),
    shift: shiftValidator,
    status: statusValidator,
    reason: v.optional(v.string()),
    mealPercent: v.optional(v.number()),
    note: v.optional(v.string()),
    // Opens a significant-change entry (24-hr family notice + reassessment task)
    significantChange: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<null> => {
    const user = await requireRole(ctx, "edit", "chart care");
    checkDate(args.date);
    const task = await getTask(ctx, user, args.taskId);
    if (!task.isActive) throw new ConvexError({ message: "This task was removed from the care plan", code: "BAD_REQUEST" });
    const problem = validateChart(task.type, args);
    if (problem) throw new ConvexError({ message: problem, code: "BAD_REQUEST" });

    const entry = {
      status: args.status,
      reason: args.status === "done" ? undefined : args.reason?.trim(),
      mealPercent: task.type === "meal" && args.status === "done" ? args.mealPercent : undefined,
      note: args.note?.trim() || undefined,
      chartedBy: user._id,
      chartedAt: new Date().toISOString(),
    };
    const existing = await ctx.db
      .query("care_charts")
      .withIndex("by_task_and_date_and_shift", (q) => q.eq("taskId", task._id).eq("date", args.date).eq("shift", args.shift))
      .first();
    if (existing) await ctx.db.patch(existing._id, entry);
    else {
      await ctx.db.insert("care_charts", {
        taskId: task._id, leadId: task.leadId, locationId: task.locationId, date: args.date, shift: args.shift, ...entry,
      });
    }

    // Exceptions go in the audit trail so surveyors can see who charted them; routine "done" taps don't
    if (args.status !== "done" || (entry.mealPercent ?? 100) <= POOR_INTAKE_PERCENT) {
      await logAction(ctx, {
        action: `care.${args.status}`,
        resourceType: "care_chart",
        resourceLabel: task.label,
        description: `${task.label} on ${args.date} ${args.shift} shift: ${args.status === "done" ? `ate ${entry.mealPercent}%` : `${args.status.replace("_", " ")} (${entry.reason})`}`,
        leadId: task.leadId,
      });
    }
    if (args.significantChange) {
      if (!entry.note) throw new ConvexError({ message: "Describe the change in the note", code: "BAD_REQUEST" });
      const lead = await getResident(ctx, user, task.leadId);
      await flagSignificantChange(ctx, user, lead, {
        observedAt: entry.chartedAt, observedDate: args.date,
        change: `${task.label}: ${entry.note}`, source: "care_chart", sourceId: task._id,
      });
    }
    return null;
  },
});

export const undoChart = mutation({
  args: { taskId: v.id("care_tasks"), date: v.string(), shift: shiftValidator },
  handler: async (ctx, args): Promise<null> => {
    const user = await requireRole(ctx, "edit", "chart care");
    const task = await getTask(ctx, user, args.taskId);
    const existing = await ctx.db
      .query("care_charts")
      .withIndex("by_task_and_date_and_shift", (q) => q.eq("taskId", task._id).eq("date", args.date).eq("shift", args.shift))
      .first();
    if (existing) await ctx.db.delete(existing._id);
    return null;
  },
});

// ─── Care task setup (nurses) ────────────────────────────────────────────────

export const listTasks = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args): Promise<Doc<"care_tasks">[]> => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "care_charting", "edit"))) return [];
    const lead = await ctx.db.get(args.leadId);
    if (!lead || !canAccessLocation(user, lead.locationId)) return [];
    return await ctx.db
      .query("care_tasks")
      .withIndex("by_lead_and_isActive", (q) => q.eq("leadId", args.leadId).eq("isActive", true))
      .take(MAX_TASKS_PER_RESIDENT);
  },
});

const taskFields = {
  type: typeValidator,
  label: v.string(),
  shifts: v.array(shiftValidator),
  assistLevel: v.optional(assistValidator),
  instructions: v.optional(v.string()),
  goal: v.optional(v.string()),
  frequency: v.optional(v.string()),
};

type TaskInput = { label: string; instructions?: string; goal?: string; frequency?: string };

/** Trims and validates the free-text fields of a care plan item. */
function cleanText(args: TaskInput) {
  const problem = validatePlanItem(args);
  if (problem) throw new ConvexError({ message: problem, code: "BAD_REQUEST" });
  return {
    label: args.label.trim(),
    instructions: args.instructions?.trim() || undefined,
    goal: args.goal?.trim() || undefined,
    frequency: args.frequency?.trim() || undefined,
  };
}

export async function assertRoomForTask(ctx: MutationCtx, leadId: Id<"leads">) {
  const active = await ctx.db
    .query("care_tasks")
    .withIndex("by_lead_and_isActive", (q) => q.eq("leadId", leadId).eq("isActive", true))
    .take(MAX_TASKS_PER_RESIDENT);
  if (active.length >= MAX_TASKS_PER_RESIDENT) {
    throw new ConvexError({ message: `A resident can have up to ${MAX_TASKS_PER_RESIDENT} active care plan items. Resolve one first.`, code: "BAD_REQUEST" });
  }
  return active;
}

export const addTask = mutation({
  args: { leadId: v.id("leads"), ...taskFields },
  handler: async (ctx, args): Promise<Id<"care_tasks">> => {
    const user = await requireRole(ctx, "manage", "change care tasks");
    const lead = await getResident(ctx, user, args.leadId);
    const text = cleanText(args);
    await assertRoomForTask(ctx, lead._id);
    const id = await ctx.db.insert("care_tasks", {
      leadId: lead._id, locationId: lead.locationId, type: args.type, shifts: cleanShifts(args.shifts),
      assistLevel: args.assistLevel, ...text, isActive: true, createdBy: user._id,
    });
    await logAction(ctx, {
      action: "care_task.create", resourceType: "care_task", resourceId: id, resourceLabel: text.label,
      description: `Added care plan item "${text.label}" for ${lead.firstName} ${lead.lastName}`, leadId: lead._id,
    });
    return id;
  },
});

export const updateTask = mutation({
  args: { id: v.id("care_tasks"), ...taskFields },
  handler: async (ctx, args): Promise<null> => {
    const user = await requireRole(ctx, "manage", "change care tasks");
    const task = await getTask(ctx, user, args.id);
    const text = cleanText(args);
    const after = { type: args.type, shifts: cleanShifts(args.shifts), assistLevel: args.assistLevel, ...text };
    await ctx.db.patch(task._id, after);
    await logAction(ctx, {
      action: "care_task.update", resourceType: "care_task", resourceId: task._id, resourceLabel: text.label,
      description: `Updated care plan item "${text.label}"`,
      before: { label: task.label, shifts: task.shifts, assistLevel: task.assistLevel, goal: task.goal, frequency: task.frequency },
      after: { label: text.label, shifts: after.shifts, assistLevel: after.assistLevel, goal: text.goal, frequency: text.frequency },
      leadId: task.leadId,
    });
    return null;
  },
});

/** Resolves an item: it leaves future shifts, but its charting history stays for surveys. */
export const removeTask = mutation({
  args: { id: v.id("care_tasks") },
  handler: async (ctx, args): Promise<null> => {
    const user = await requireRole(ctx, "manage", "change care tasks");
    const task = await getTask(ctx, user, args.id);
    if (!task.isActive) return null;
    await ctx.db.patch(task._id, { isActive: false, deactivatedAt: new Date().toISOString(), resolvedBy: user._id });
    await logAction(ctx, {
      action: "care_task.resolve", resourceType: "care_task", resourceId: task._id, resourceLabel: task.label,
      description: `Resolved care plan item "${task.label}"`, leadId: task.leadId,
    });
    return null;
  },
});

/** One tap to give a resident the standard ADL list. Skips tasks they already have. */
export const addDefaultTasks = mutation({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args): Promise<number> => {
    const user = await requireRole(ctx, "manage", "change care tasks");
    const lead = await getResident(ctx, user, args.leadId);
    const existing = await ctx.db
      .query("care_tasks")
      .withIndex("by_lead_and_isActive", (q) => q.eq("leadId", lead._id).eq("isActive", true))
      .take(MAX_TASKS_PER_RESIDENT);
    const have = new Set(existing.map((t) => t.label.toLowerCase()));
    const toAdd = DEFAULT_TASKS.filter((t) => !have.has(t.label.toLowerCase())).slice(0, MAX_TASKS_PER_RESIDENT - existing.length);
    for (const t of toAdd) {
      await ctx.db.insert("care_tasks", { leadId: lead._id, locationId: lead.locationId, ...t, isActive: true, createdBy: user._id });
    }
    if (toAdd.length) {
      await logAction(ctx, {
        action: "care_task.defaults", resourceType: "care_task", resourceLabel: `${lead.firstName} ${lead.lastName}`,
        description: `Added ${toAdd.length} standard care tasks for ${lead.firstName} ${lead.lastName}`, leadId: lead._id,
      });
    }
    return toAdd.length;
  },
});

