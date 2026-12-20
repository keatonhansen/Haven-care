import { HerculesAgents, runFinishedValidator } from "@usehercules/agents/convex";
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { components, internal } from "./_generated/api";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser } from "./locationScope";
import { buildReadingPrompt, firstNameOf, shouldStartDailyReading } from "./futureTellerLogic";

// Future Teller agent. Its events arrive on the shared route convex/http.ts registers once (support.registerRoutes).
export const futureTeller: HerculesAgents = new HerculesAgents(components.herculesAgents, {
  agentId: "01MA7H6VGJ0XMTAWGC5AQ1GN0H",
  onRunFinished: internal.futureTeller.onRunFinished,
  // Each run costs credits: a user can ask for at most 3 readings by hand per hour.
  limits: { runsPerUserPerHour: 3 },
});

// The daily job starts at most this many runs per batch, then waits a minute (the org allows 60 runs a minute).
const DAILY_BATCH = 20;

async function requireUser(ctx: QueryCtx | MutationCtx): Promise<Doc<"users">> {
  const user = await getCurrentUser(ctx);
  if (!user) throw new ConvexError({ message: "Sign in to get your reading.", code: "UNAUTHENTICATED" });
  return user;
}

async function latestReading(ctx: MutationCtx, userId: Id<"users">) {
  return await ctx.db
    .query("future_readings")
    .withIndex("by_user_and_started", (q) => q.eq("userId", userId))
    .order("desc")
    .first();
}

/** The signed-in user's readings, newest first. Nobody else's. */
export const list = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    return await ctx.db
      .query("future_readings")
      .withIndex("by_user_and_started", (q) => q.eq("userId", user._id))
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

/** Whether the signed-in user gets a daily reading, and whether one is being written now. */
export const status = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const sub = await ctx.db
      .query("future_teller_subscriptions")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .unique();
    const running = await ctx.db
      .query("future_readings")
      .withIndex("by_user_and_status", (q) => q.eq("userId", user._id).eq("status", "running"))
      .first();
    return { dailyEnabled: sub?.enabled ?? false, running: running !== null };
  },
});

/** Turns the signed-in user's daily reading on or off. */
export const setDaily = mutation({
  args: { enabled: v.boolean() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const fields = { enabled: args.enabled, updatedAt: new Date().toISOString() };
    const sub = await ctx.db
      .query("future_teller_subscriptions")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .unique();
    if (sub) await ctx.db.patch("future_teller_subscriptions", sub._id, fields);
    else await ctx.db.insert("future_teller_subscriptions", { userId: user._id, ...fields });
    return null;
  },
});

/** Starts a reading now, as the signed-in user (send reads them from ctx.auth). */
export const readNow = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const latest = await latestReading(ctx, user._id);
    if (latest?.status === "running") {
      throw new ConvexError({ message: "Your reading is still being written.", code: "CONFLICT" });
    }
    const startedAt = new Date().toISOString();
    // Throws a ConvexError with an agent code (e.g. end_user_rate_limited) when refused; the page maps it.
    const { runId, threadId } = await futureTeller.send(ctx, {
      text: buildReadingPrompt({ firstName: firstNameOf(user.name), todayIso: startedAt }),
    });
    await ctx.db.insert("future_readings", {
      userId: user._id, runId, threadId, status: "running", trigger: "manual", startedAt,
      reading: null, errorCode: null, cappedReason: null, credits: 0,
    });
    return null;
  },
});

/**
 * The daily cron, and its own continuation. Starts one run for each signed-in user who turned the daily
 * reading on, in bounded batches. A cron has no signed-in session, so the app's backend starts the run for that
 * user and saves the result on their row; nobody who has not signed in and opted in ever gets a run.
 */
export const startDaily = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, args) => {
    const page = await ctx.db
      .query("future_teller_subscriptions")
      .withIndex("by_enabled", (q) => q.eq("enabled", true))
      .paginate({ numItems: DAILY_BATCH, cursor: args.cursor ?? null });
    const nowMs = Date.now();
    for (const sub of page.page) {
      const user = await ctx.db.get("users", sub.userId);
      if (!user || user.isActive === false) continue;
      const latest = await latestReading(ctx, user._id);
      if (!shouldStartDailyReading({ latest, nowMs })) continue;
      await startScheduledReading(ctx, user);
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(60_000, internal.futureTeller.startDaily, { cursor: page.continueCursor });
    }
    return null;
  },
});

async function startScheduledReading(ctx: MutationCtx, user: Doc<"users">) {
  const startedAt = new Date().toISOString();
  const base = { userId: user._id, trigger: "scheduled" as const, startedAt, reading: null, cappedReason: null, credits: 0 };
  try {
    const { runId, threadId } = await futureTeller.run(ctx, {
      text: buildReadingPrompt({ firstName: firstNameOf(user.name), todayIso: startedAt }),
    });
    await ctx.db.insert("future_readings", { ...base, runId, threadId, status: "running", errorCode: null });
  } catch (error) {
    // Keep a visible record so the user sees today's reading didn't happen, with a friendly sentence.
    const code = error instanceof ConvexError && typeof error.data?.code === "string" ? error.data.code : "run_failed";
    console.error("Daily future reading did not start:", code);
    await ctx.db.insert("future_readings", {
      ...base, runId: `not-started-${user._id}-${startedAt}`, threadId: "", status: "failed",
      finishedAt: startedAt, errorCode: code,
    });
  }
}

/** Called once for every finished run of this agent. Saves the reply on the user's row. */
export const onRunFinished = internalMutation({
  args: runFinishedValidator.fields,
  handler: async (ctx, run) => {
    const row = await ctx.db
      .query("future_readings")
      .withIndex("by_run", (q) => q.eq("runId", run.runId))
      .unique();
    if (row === null) return null;
    if (run.error) console.error(`Future reading run ${run.runId} failed: ${run.error.code} ${run.error.message}`);
    await ctx.db.patch("future_readings", row._id, {
      status: run.status,
      finishedAt: new Date().toISOString(),
      reading: run.output,
      errorCode: run.error?.code ?? null,
      cappedReason: run.cappedReason ?? null,
      credits: run.usage?.credits ?? 0,
    });
    return null;
  },
});
