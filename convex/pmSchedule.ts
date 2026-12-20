import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import {
  canEditMaintenance as canEdit, fail, isDay as isDate, latestLoggableDay, requireLocation, requireMaintenanceEditor, requireUser,
} from "./maintenanceAccess.ts";
import {
  BUILT_IN_KEYS, MAX_CUSTOM_TASKS, MAX_NOTE, PM_TASKS, validateCustomTask, validateInterval,
} from "./pmScheduleLogic.ts";
import type { PmGroup, PmSource } from "./pmScheduleLogic.ts";

// Linked tasks are logged on the page that owns their record
const SOURCE_PAGE: Record<PmSource, string> = {
  water: "Building Safety", fire_drill: "Building Safety", disaster_drill: "Building Safety", pest: "Pest Control",
};

const requireEditor = (user: Doc<"users">) =>
  requireMaintenanceEditor(user, "Only maintenance staff and administrators can change the schedule");

const getSettings = (ctx: QueryCtx | MutationCtx, locationId: Id<"locations">) =>
  ctx.db.query("pm_settings").withIndex("by_location", (q) => q.eq("locationId", locationId)).unique();

async function settingsFor(ctx: MutationCtx, locationId: Id<"locations">): Promise<Doc<"pm_settings">> {
  const existing = await getSettings(ctx, locationId);
  if (existing) return existing;
  const id = await ctx.db.insert("pm_settings", { locationId, intervals: {}, customTasks: [], last: {} });
  const created = await ctx.db.get("pm_settings", id);
  return created ?? fail("NOT_FOUND", "Couldn't create the schedule");
}

/** The task's name and whether it can be checked off here (linked tasks come from other logs). */
function findTask(settings: Doc<"pm_settings"> | null, key: string) {
  const builtIn = PM_TASKS.find((t) => t.key === key);
  if (builtIn) return { name: builtIn.name, source: builtIn.source };
  const custom = settings?.customTasks.find((t) => t.key === key);
  return custom ? { name: custom.name, source: undefined } : null;
}

/** Latest dates from the Building Safety logs that feed linked tasks. */
async function linkedDates(ctx: QueryCtx, locationId: Id<"locations">, today: string): Promise<Record<PmSource, string | null>> {
  const water = await ctx.db
    .query("water_temps")
    .withIndex("by_location_and_reading", (q) => q.eq("locationId", locationId))
    .order("desc")
    .first();
  // Drills are indexed by year; this year and last cover the 90 and 180 day intervals
  const year = Number(today.slice(0, 4));
  const latestDrill = async (drillType: "fire" | "disaster") => {
    for (const y of [year, year - 1]) {
      const drills = await ctx.db
        .query("fire_drills")
        .withIndex("by_type_and_year", (q) => q.eq("drillType", drillType).eq("year", y))
        .take(200);
      const mine = drills.filter((d) => d.locationId === locationId).map((d) => d.drillDate).sort();
      if (mine.length) return mine[mine.length - 1];
    }
    return null;
  };
  const pest = await ctx.db
    .query("pest_visits")
    .withIndex("by_location_and_date", (q) => q.eq("locationId", locationId))
    .order("desc")
    .first();
  return {
    // Readings are stored as UTC instants; the frontend shows them in local time
    water: water?.readingAt ?? null,
    fire_drill: await latestDrill("fire"),
    disaster_drill: await latestDrill("disaster"),
    pest: pest?.serviceDate ?? null,
  };
}

export type PmTaskRow = {
  key: string;
  name: string;
  group: PmGroup;
  days: number;
  defaultDays: number | null;
  months: number[] | null;
  source: PmSource | null;
  custom: boolean;
  /** YYYY-MM-DD, or an ISO instant for hot water readings */
  lastDone: string | null;
  lastBy: string | null;
};

/** Every task on a community's schedule with when it was last done. Shared with the maintenance overview. */
export async function loadScheduleRows(ctx: QueryCtx, locationId: Id<"locations">, today: string): Promise<{ settings: Doc<"pm_settings"> | null; tasks: PmTaskRow[] }> {
  const settings = await getSettings(ctx, locationId);
  const linked = await linkedDates(ctx, locationId, today);
  const intervals = settings?.intervals ?? {};
  const last = settings?.last ?? {};
  const builtIn: PmTaskRow[] = PM_TASKS.map((t) => ({
    key: t.key, name: t.name, group: t.group, days: intervals[t.key] ?? t.days, defaultDays: t.days,
    months: t.months ?? null, source: t.source ?? null, custom: false,
    lastDone: t.source ? linked[t.source] : last[t.key]?.on ?? null,
    lastBy: t.source ? null : last[t.key]?.by ?? null,
  }));
  const custom: PmTaskRow[] = (settings?.customTasks ?? []).map((t) => ({
    key: t.key, name: t.name, group: t.group as PmGroup, days: t.days, defaultDays: null, months: null,
    source: null, custom: true, lastDone: last[t.key]?.on ?? null, lastBy: last[t.key]?.by ?? null,
  }));
  return { settings, tasks: [...builtIn, ...custom] };
}

export const schedule = query({
  args: { locationId: v.optional(v.id("locations")), today: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return { locationId: null, tasks: [], canEdit: false };
    const today = isDate(args.today) ? args.today : new Date().toISOString().slice(0, 10);
    const { tasks } = await loadScheduleRows(ctx, locationId, today);
    return { locationId, tasks, canEdit: canEdit(user) };
  },
});

/** Recent completions of one task, for its history. */
export const history = query({
  args: { locationId: v.optional(v.id("locations")), taskKey: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return [];
    const logs = await ctx.db
      .query("pm_logs")
      .withIndex("by_location_and_task_and_date", (q) => q.eq("locationId", locationId).eq("taskKey", args.taskKey))
      .order("desc")
      .take(10);
    return logs.map((l) => ({ ...l, canDelete: l.doneById === user._id || canEdit(user) }));
  },
});

export const logTask = mutation({
  args: { locationId: v.optional(v.id("locations")), taskKey: v.string(), doneOn: v.string(), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const locationId = await requireLocation(ctx, user, args.locationId);
    if (!isDate(args.doneOn) || args.doneOn > latestLoggableDay() || args.doneOn < "2000-01-01") fail("BAD_REQUEST", "Enter the date it was done (not in the future)");
    const settings = await settingsFor(ctx, locationId);
    const task = findTask(settings, args.taskKey);
    if (!task) return fail("NOT_FOUND", "That task isn't on the schedule");
    if (task.source) fail("BAD_REQUEST", `Log this on the ${SOURCE_PAGE[task.source]} page`);
    const note = args.note?.trim().slice(0, MAX_NOTE) || undefined;
    const by = user.name ?? "Staff";
    const id = await ctx.db.insert("pm_logs", {
      locationId, taskKey: args.taskKey, taskName: task.name, doneOn: args.doneOn, note, doneById: user._id, doneByName: by,
    });
    // A past-dated entry only moves the due date if it's the latest
    const current = settings.last[args.taskKey];
    if (!current || args.doneOn >= current.on) {
      await ctx.db.patch("pm_settings", settings._id, { last: { ...settings.last, [args.taskKey]: { on: args.doneOn, by } } });
    }
    return id;
  },
});

export const deleteLog = mutation({
  args: { id: v.id("pm_logs") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const log = await ctx.db.get("pm_logs", args.id);
    if (!log) return fail("NOT_FOUND", "Entry not found");
    await requireLocation(ctx, user, log.locationId);
    if (log.doneById !== user._id && !canEdit(user)) fail("FORBIDDEN", "Only the person who logged it or an administrator can remove it");
    await ctx.db.delete("pm_logs", args.id);
    const settings = await settingsFor(ctx, log.locationId);
    const latest = await ctx.db
      .query("pm_logs")
      .withIndex("by_location_and_task_and_date", (q) => q.eq("locationId", log.locationId).eq("taskKey", log.taskKey))
      .order("desc")
      .first();
    const last = { ...settings.last };
    if (latest) last[log.taskKey] = { on: latest.doneOn, by: latest.doneByName };
    else delete last[log.taskKey];
    await ctx.db.patch("pm_settings", settings._id, { last });
    await logAction(ctx, {
      action: "delete", resourceType: "pm_log", resourceId: args.id, resourceLabel: log.taskName,
      before: { doneOn: log.doneOn, doneBy: log.doneByName, note: log.note },
      description: `Removed maintenance entry "${log.taskName}" from ${log.doneOn}`,
    });
    return null;
  },
});

/** Change how often a task repeats. `days: null` restores the suggested interval. */
export const setInterval = mutation({
  args: { locationId: v.optional(v.id("locations")), taskKey: v.string(), days: v.union(v.number(), v.null()) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    requireEditor(user);
    const locationId = await requireLocation(ctx, user, args.locationId);
    const settings = await settingsFor(ctx, locationId);
    if (args.days !== null) {
      const err = validateInterval(args.days);
      if (err) fail("BAD_REQUEST", err);
    }
    const custom = settings.customTasks.find((t) => t.key === args.taskKey);
    if (custom) {
      if (args.days === null) return null;
      const customTasks = settings.customTasks.map((t) => (t.key === args.taskKey ? { ...t, days: args.days ?? t.days } : t));
      await ctx.db.patch("pm_settings", settings._id, { customTasks });
      return null;
    }
    const builtIn = PM_TASKS.find((t) => t.key === args.taskKey);
    if (!builtIn) return fail("NOT_FOUND", "That task isn't on the schedule");
    const intervals = { ...settings.intervals };
    if (args.days === null || args.days === builtIn.days) delete intervals[args.taskKey];
    else intervals[args.taskKey] = args.days;
    await ctx.db.patch("pm_settings", settings._id, { intervals });
    return null;
  },
});

export const addCustomTask = mutation({
  args: { locationId: v.optional(v.id("locations")), name: v.string(), group: v.string(), days: v.number() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    requireEditor(user);
    const locationId = await requireLocation(ctx, user, args.locationId);
    const err = validateCustomTask(args.name, args.group, args.days);
    if (err) fail("BAD_REQUEST", err);
    const settings = await settingsFor(ctx, locationId);
    if (settings.customTasks.length >= MAX_CUSTOM_TASKS) fail("BAD_REQUEST", `You can add up to ${MAX_CUSTOM_TASKS} of your own tasks`);
    const name = args.name.trim();
    if (settings.customTasks.some((t) => t.name.toLowerCase() === name.toLowerCase())) fail("CONFLICT", "That task is already on the schedule");
    let key = `c${Date.now().toString(36)}`;
    while (BUILT_IN_KEYS.has(key) || settings.customTasks.some((t) => t.key === key)) key += "x";
    await ctx.db.patch("pm_settings", settings._id, { customTasks: [...settings.customTasks, { key, name, group: args.group, days: args.days }] });
    await logAction(ctx, { action: "create", resourceType: "pm_task", resourceId: key, resourceLabel: name, description: `Added maintenance task "${name}"` });
    return key;
  },
});

export const removeCustomTask = mutation({
  args: { locationId: v.optional(v.id("locations")), taskKey: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    requireEditor(user);
    const locationId = await requireLocation(ctx, user, args.locationId);
    const settings = await settingsFor(ctx, locationId);
    const task = settings.customTasks.find((t) => t.key === args.taskKey);
    if (!task) return fail("NOT_FOUND", "Only your own tasks can be removed");
    // Past log entries stay as documentation; they keep the task's name
    const last = { ...settings.last };
    delete last[args.taskKey];
    await ctx.db.patch("pm_settings", settings._id, { customTasks: settings.customTasks.filter((t) => t.key !== args.taskKey), last });
    await logAction(ctx, { action: "delete", resourceType: "pm_task", resourceId: task.key, resourceLabel: task.name, description: `Removed maintenance task "${task.name}"` });
    return null;
  },
});
