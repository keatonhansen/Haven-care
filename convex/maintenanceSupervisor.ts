import { HerculesAgents, runFinishedValidator } from "@usehercules/agents/convex";
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { components, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireLocation, requireMaintenanceEditor, requireUser } from "./maintenanceAccess.ts";
import { loadScheduleRows } from "./pmSchedule.ts";
import { PM_GROUPS, PM_TASKS, needsAttention, statusText, taskStatus } from "./pmScheduleLogic.ts";
import { ORDER_TYPE_LABELS } from "./workOrders.ts";
import {
  buildSupervisorPrompt, shouldStartDailyReview, type SupervisorSnapshot,
} from "./maintenanceSupervisorLogic.ts";

// Maintenance And Building Supervisor agent. Its events arrive on the shared route that
// convex/http.ts registers once for every agent (support.registerRoutes).
export const maintenanceSupervisor: HerculesAgents = new HerculesAgents(components.herculesAgents, {
  agentId: "01MA7J03ACFFVNV9EXQAY5MG8H",
  onRunFinished: internal.maintenanceSupervisor.onRunFinished,
  // Each run costs credits: a lead can start at most 3 by hand per hour.
  limits: { runsPerUserPerHour: 3 },
});

const MAX_OPEN = 200;
// The daily job starts at most this many community runs per batch, then waits a minute.
const DAILY_BATCH = 20;

const requireEditor = (user: Doc<"users">) =>
  requireMaintenanceEditor(user, "Only maintenance staff and administrators can run the maintenance review");

async function runInProgress(ctx: QueryCtx | MutationCtx, locationId: Id<"locations">): Promise<boolean> {
  const running = await ctx.db
    .query("maintenance_supervisor_reviews")
    .withIndex("by_location_and_status", (q) => q.eq("locationId", locationId).eq("status", "running"))
    .first();
  return running !== null;
}

const readSettings = (ctx: QueryCtx | MutationCtx, locationId: Id<"locations">) =>
  ctx.db.query("maintenance_supervisor_settings").withIndex("by_location", (q) => q.eq("locationId", locationId)).unique();

const todayIso = () => new Date().toISOString().slice(0, 10);
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Open work orders and preventive maintenance needing attention, with only what the agent needs. */
async function readSnapshot(ctx: MutationCtx, locationId: Id<"locations">): Promise<SupervisorSnapshot> {
  const today = todayIso();
  const byStatus = (status: "open" | "in_progress") =>
    ctx.db
      .query("work_orders")
      .withIndex("by_location_and_status_and_completed", (q) => q.eq("locationId", locationId).eq("status", status))
      .take(MAX_OPEN);
  const [open, active, schedule, location] = await Promise.all([
    byStatus("open"), byStatus("in_progress"), loadScheduleRows(ctx, locationId, today), ctx.db.get("locations", locationId),
  ]);
  const rank = { urgent: 0, normal: 1, low: 2 } as const;
  const orders = [...open, ...active].sort((a, b) => rank[a.priority] - rank[b.priority] || a._creationTime - b._creationTime);
  const groupLabel = new Map<string, string>(PM_GROUPS.map((g) => [g.key, g.label]));
  const tasks = schedule.tasks.flatMap((t) => {
    const months = PM_TASKS.find((p) => p.key === t.key)?.months;
    const s = taskStatus({ months }, t.days, t.lastDone ? t.lastDone.slice(0, 10) : null, today);
    return needsAttention(s.level) ? [{ name: t.name, group: groupLabel.get(t.group) ?? t.group, status: statusText(s) }] : [];
  });
  return {
    communityName: location?.name ?? "Community",
    today,
    workOrders: orders.map((o) => ({
      description: o.description,
      type: ORDER_TYPE_LABELS[o.orderType] ?? o.orderType,
      priority: o.priority,
      status: o.status,
      where: o.unitNumber ? `Apt ${o.unitNumber}` : (o.location ?? ""),
      dueDate: o.dueDate?.slice(0, 10) ?? "",
      openedOn: dayOf(o._creationTime),
    })),
    tasks,
  };
}

/** Reviews for one community, newest first. Maintenance staff and leaders only. */
export const list = query({
  args: { locationId: v.optional(v.id("locations")), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    requireEditor(user);
    const locationId = await requireLocation(ctx, user, args.locationId);
    return await ctx.db
      .query("maintenance_supervisor_reviews")
      .withIndex("by_location_and_started_at", (q) => q.eq("locationId", locationId))
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

/** Whether the daily review is on for the community, and whether a run is going now. */
export const status = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    requireEditor(user);
    const locationId = await requireLocation(ctx, user, args.locationId);
    const settings = await readSettings(ctx, locationId);
    return {
      locationId,
      // Off until a signed-in lead turns it on, so every run traces back to a signed-in person.
      dailyEnabled: settings?.enabled ?? false,
      updatedByName: settings?.updatedByName ?? null,
      running: await runInProgress(ctx, locationId),
    };
  },
});

/** Starts a review now, as the signed-in user. */
export const runNow = mutation({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    requireEditor(user);
    const locationId = await requireLocation(ctx, user, args.locationId);
    if (await runInProgress(ctx, locationId)) {
      throw new ConvexError({ message: "A maintenance review is still going.", code: "CONFLICT" });
    }
    const snapshot = await readSnapshot(ctx, locationId);
    // send() runs the agent for the signed-in user (ctx.auth) and throws a ConvexError with an agent code on refusal.
    const { runId, threadId } = await maintenanceSupervisor.send(ctx, { text: buildSupervisorPrompt(snapshot) });
    await ctx.db.insert("maintenance_supervisor_reviews", {
      locationId, runId, threadId, status: "running", trigger: "manual",
      requestedBy: user._id, requestedByName: user.name,
      openOrderCount: snapshot.workOrders.length, taskCount: snapshot.tasks.length,
      startedAt: new Date().toISOString(), report: null, errorCode: null, cappedReason: null, credits: 0,
    });
    return null;
  },
});

/** Pause or resume the daily review for a community. */
export const setDaily = mutation({
  args: { locationId: v.optional(v.id("locations")), enabled: v.boolean() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    requireEditor(user);
    const locationId = await requireLocation(ctx, user, args.locationId);
    const fields = { enabled: args.enabled, updatedBy: user._id, updatedByName: user.name, updatedAt: new Date().toISOString() };
    const existing = await readSettings(ctx, locationId);
    if (existing) await ctx.db.patch("maintenance_supervisor_settings", existing._id, fields);
    else await ctx.db.insert("maintenance_supervisor_settings", { locationId, ...fields });
    return null;
  },
});

/**
 * The daily cron, and its own continuation. One run per community where a signed-in lead turned the
 * review on, in bounded batches. Skips a community whose last run has not ended (a second run is charged),
 * and skips when the lead who turned it on is no longer active.
 */
export const startScheduled = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, args) => {
    const page = await ctx.db
      .query("maintenance_supervisor_settings")
      .withIndex("by_enabled", (q) => q.eq("enabled", true))
      .paginate({ numItems: DAILY_BATCH, cursor: args.cursor ?? null });
    for (const settings of page.page) {
      const lead = await ctx.db.get("users", settings.updatedBy);
      if (!lead || lead.isActive === false) continue;
      if (!shouldStartDailyReview({ enabled: settings.enabled, runInProgress: await runInProgress(ctx, settings.locationId) })) continue;
      await startScheduledReview(ctx, settings);
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(60_000, internal.maintenanceSupervisor.startScheduled, { cursor: page.continueCursor });
    }
    return null;
  },
});

async function startScheduledReview(ctx: MutationCtx, settings: Doc<"maintenance_supervisor_settings">) {
  const snapshot = await readSnapshot(ctx, settings.locationId);
  const startedAt = new Date().toISOString();
  const base = {
    locationId: settings.locationId, trigger: "scheduled" as const, startedAt,
    requestedBy: settings.updatedBy, requestedByName: settings.updatedByName,
    openOrderCount: snapshot.workOrders.length, taskCount: snapshot.tasks.length,
    report: null, cappedReason: null, credits: 0,
  };
  try {
    // A cron has no signed-in session: the app's backend starts the run on behalf of the lead who turned it on.
    const { runId, threadId } = await maintenanceSupervisor.run(ctx, { text: buildSupervisorPrompt(snapshot) });
    await ctx.db.insert("maintenance_supervisor_reviews", { ...base, runId, threadId, status: "running", errorCode: null });
  } catch (error) {
    // Keep a visible record so leads see the daily review did not happen.
    const code = error instanceof ConvexError && typeof error.data?.code === "string" ? error.data.code : "run_failed";
    console.error("Scheduled maintenance review did not start:", code);
    await ctx.db.insert("maintenance_supervisor_reviews", {
      ...base, runId: `not-started-${settings.locationId}-${startedAt}`, threadId: "", status: "failed",
      finishedAt: startedAt, errorCode: code,
    });
  }
}

/** Called once for every finished run of this agent. Saves the report so the page can show it. */
export const onRunFinished = internalMutation({
  args: runFinishedValidator.fields,
  handler: async (ctx, run) => {
    const row = await ctx.db
      .query("maintenance_supervisor_reviews")
      .withIndex("by_run", (q) => q.eq("runId", run.runId))
      .unique();
    if (row === null) return null;
    if (run.error) console.error(`Maintenance review run ${run.runId} failed: ${run.error.code} ${run.error.message}`);
    await ctx.db.patch("maintenance_supervisor_reviews", row._id, {
      status: run.status,
      finishedAt: new Date().toISOString(),
      report: run.output,
      errorCode: run.error?.code ?? null,
      cappedReason: run.cappedReason ?? null,
      credits: run.usage?.credits ?? 0,
    });
    return null;
  },
});
