import { HerculesAgents, runFinishedValidator } from "@usehercules/agents/convex";
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { components, internal } from "./_generated/api";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel.d.ts";
import { getCurrentUser } from "./locationScope";
import { DIETETICS_PROMPT, canUseDieteticsAdvisor, shouldStartWeeklyDietetics } from "./dieteticsAdvisorLogic";

// Dietetics And Food Services Advisor agent. Its events arrive on the shared route that
// convex/http.ts registers once for every agent (support.registerRoutes).
export const dieteticsAgent: HerculesAgents = new HerculesAgents(components.herculesAgents, {
  agentId: "01MA7J6KA46P1KTXVXNM7FJP33",
  onRunFinished: internal.dieteticsAdvisor.onRunFinished,
  // Each run costs credits: a user can start at most 3 by hand per hour.
  limits: { runsPerUserPerHour: 3 },
});

async function requireAllowed(ctx: QueryCtx | MutationCtx): Promise<Doc<"users">> {
  const user = await getCurrentUser(ctx);
  if (!user) throw new ConvexError({ message: "Sign in to use the dietary advisor.", code: "UNAUTHENTICATED" });
  if (!canUseDieteticsAdvisor(user.role)) {
    throw new ConvexError({ message: "Only leaders, dining and clinical staff can use the dietary advisor.", code: "FORBIDDEN" });
  }
  return user;
}

async function runInProgress(ctx: QueryCtx | MutationCtx): Promise<boolean> {
  const running = await ctx.db
    .query("dietetics_reviews")
    .withIndex("by_status", (q) => q.eq("status", "running"))
    .first();
  return running !== null;
}

async function readSettings(ctx: QueryCtx | MutationCtx) {
  return await ctx.db.query("dietetics_settings").first();
}

/** Briefings for the page, newest first. */
export const list = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    await requireAllowed(ctx);
    return await ctx.db
      .query("dietetics_reviews")
      .withIndex("by_started_at")
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

/** Whether the weekly review is on, and whether a run is going now. */
export const status = query({
  args: {},
  handler: async (ctx) => {
    await requireAllowed(ctx);
    const settings = await readSettings(ctx);
    return {
      // Off until a signed-in user turns it on, so every run traces back to a signed-in person.
      weeklyEnabled: settings?.enabled ?? false,
      updatedByName: settings?.updatedByName ?? null,
      running: await runInProgress(ctx),
    };
  },
});

/** Starts a review now, as the signed-in user. */
export const runNow = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireAllowed(ctx);
    if (await runInProgress(ctx)) {
      throw new ConvexError({ message: "A dietary review is still going.", code: "CONFLICT" });
    }
    // send() reads the signed-in user from ctx.auth and throws a ConvexError with an agent code on refusal.
    const { runId, threadId } = await dieteticsAgent.send(ctx, { text: DIETETICS_PROMPT });
    await ctx.db.insert("dietetics_reviews", {
      runId, threadId, status: "running", trigger: "manual",
      requestedBy: user._id, requestedByName: user.name, startedAt: new Date().toISOString(),
      briefing: null, errorCode: null, cappedReason: null, credits: 0,
    });
    return null;
  },
});

/** Pause or resume the weekly review. */
export const setWeekly = mutation({
  args: { enabled: v.boolean() },
  handler: async (ctx, args) => {
    const user = await requireAllowed(ctx);
    const fields = {
      enabled: args.enabled,
      updatedBy: user._id,
      updatedByName: user.name,
      updatedAt: new Date().toISOString(),
    };
    const existing = await readSettings(ctx);
    if (existing) await ctx.db.patch("dietetics_settings", existing._id, fields);
    else await ctx.db.insert("dietetics_settings", fields);
    return null;
  },
});

/** The weekly cron. Skips when paused or when the last run has not ended (a second run is charged). */
export const startScheduled = internalMutation({
  args: {},
  handler: async (ctx) => {
    const settings = await readSettings(ctx);
    const enabled = settings?.enabled ?? false;
    if (!shouldStartWeeklyDietetics({ enabled, runInProgress: await runInProgress(ctx) })) return null;
    // Skip if the user who turned it on no longer exists or was deactivated.
    const owner = settings ? await ctx.db.get("users", settings.updatedBy) : null;
    if (!owner || owner.isActive === false) return null;
    const startedAt = new Date().toISOString();
    const base = {
      trigger: "scheduled" as const, startedAt, requestedBy: owner._id, requestedByName: owner.name,
      briefing: null, cappedReason: null, credits: 0,
    };
    try {
      // A cron has no session, so the backend starts the run for the signed-in user who turned it on.
      const { runId, threadId } = await dieteticsAgent.run(ctx, { text: DIETETICS_PROMPT });
      await ctx.db.insert("dietetics_reviews", { ...base, runId, threadId, status: "running", errorCode: null });
    } catch (error) {
      // Keep a visible record so staff see the weekly review did not happen.
      const code =
        error instanceof ConvexError && typeof error.data?.code === "string" ? error.data.code : "run_failed";
      console.error("Scheduled dietary review did not start:", code);
      await ctx.db.insert("dietetics_reviews", {
        ...base, runId: `not-started-${startedAt}`, threadId: "", status: "failed", finishedAt: startedAt, errorCode: code,
      });
    }
    return null;
  },
});

/** Called once for every finished run of this agent. Saves the reply so the page can show it. */
export const onRunFinished = internalMutation({
  args: runFinishedValidator.fields,
  handler: async (ctx, run) => {
    const row = await ctx.db
      .query("dietetics_reviews")
      .withIndex("by_run", (q) => q.eq("runId", run.runId))
      .unique();
    if (row === null) return null;
    if (run.error) console.error(`Dietary review run ${run.runId} failed: ${run.error.code} ${run.error.message}`);
    await ctx.db.patch("dietetics_reviews", row._id, {
      status: run.status,
      finishedAt: new Date().toISOString(),
      briefing: run.output,
      errorCode: run.error?.code ?? null,
      cappedReason: run.cappedReason ?? null,
      credits: run.usage?.credits ?? 0,
    });
    return null;
  },
});
