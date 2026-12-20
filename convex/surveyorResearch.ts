import { HerculesAgents, runFinishedValidator } from "@usehercules/agents/convex";
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { components, internal } from "./_generated/api";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireCorporateOrAdmin } from "./locationScope";
import { SURVEYOR_PROMPT, shouldStartWeeklyResearch } from "./surveyorResearchLogic";

// State Officer and Surveyor Research Assistant. Its events arrive on the shared route that
// convex/http.ts registers once for every agent (support.registerRoutes).
export const surveyorAgent: HerculesAgents = new HerculesAgents(components.herculesAgents, {
  agentId: "01MA7GWX6YZXP194F5EH8WB5WE",
  onRunFinished: internal.surveyorResearch.onRunFinished,
  // Each run costs credits: a leader can start at most 3 by hand per hour.
  limits: { runsPerUserPerHour: 3 },
});

async function runInProgress(ctx: QueryCtx | MutationCtx): Promise<boolean> {
  const running = await ctx.db
    .query("surveyor_research")
    .withIndex("by_status", (q) => q.eq("status", "running"))
    .first();
  return running !== null;
}

async function readSettings(ctx: QueryCtx | MutationCtx) {
  return await ctx.db.query("surveyor_research_settings").first();
}

/** Reports for the page, newest first. Leaders only. */
export const list = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    await requireCorporateOrAdmin(ctx);
    return await ctx.db
      .query("surveyor_research")
      .withIndex("by_started_at")
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

/** Whether the weekly research is on, and whether a run is going now. */
export const status = query({
  args: {},
  handler: async (ctx) => {
    await requireCorporateOrAdmin(ctx);
    const settings = await readSettings(ctx);
    return {
      // Off until a signed-in leader turns it on, so every run traces back to a signed-in person.
      weeklyEnabled: settings?.enabled ?? false,
      updatedByName: settings?.updatedByName ?? null,
      running: await runInProgress(ctx),
    };
  },
});

/** Starts research now, as the signed-in leader. */
export const runNow = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireCorporateOrAdmin(ctx);
    if (await runInProgress(ctx)) {
      throw new ConvexError({ message: "Surveyor research is still going.", code: "CONFLICT" });
    }
    // send() reads the signed-in user from ctx.auth and throws a ConvexError with an agent code on refusal.
    const { runId, threadId } = await surveyorAgent.send(ctx, { text: SURVEYOR_PROMPT });
    await ctx.db.insert("surveyor_research", {
      runId,
      threadId,
      status: "running",
      trigger: "manual",
      requestedBy: user._id,
      requestedByName: user.name,
      startedAt: new Date().toISOString(),
      report: null,
      errorCode: null,
      cappedReason: null,
      credits: 0,
    });
    return null;
  },
});

/** Pause or resume the weekly research. */
export const setWeekly = mutation({
  args: { enabled: v.boolean() },
  handler: async (ctx, args) => {
    const user = await requireCorporateOrAdmin(ctx);
    const fields = {
      enabled: args.enabled,
      updatedBy: user._id,
      updatedByName: user.name,
      updatedAt: new Date().toISOString(),
    };
    const existing = await readSettings(ctx);
    if (existing) await ctx.db.patch("surveyor_research_settings", existing._id, fields);
    else await ctx.db.insert("surveyor_research_settings", fields);
    return null;
  },
});

/** The weekly cron. Skips when paused or when the last run has not ended (a second run is charged). */
export const startScheduled = internalMutation({
  args: {},
  handler: async (ctx) => {
    const settings = await readSettings(ctx);
    const enabled = settings?.enabled ?? false;
    if (!shouldStartWeeklyResearch({ enabled, runInProgress: await runInProgress(ctx) })) return null;
    const startedAt = new Date().toISOString();
    try {
      const { runId, threadId } = await surveyorAgent.run(ctx, { text: SURVEYOR_PROMPT });
      await ctx.db.insert("surveyor_research", {
        runId, threadId, status: "running", trigger: "scheduled", startedAt,
        requestedBy: settings?.updatedBy, requestedByName: settings?.updatedByName,
        report: null, errorCode: null, cappedReason: null, credits: 0,
      });
    } catch (error) {
      // Keep a visible record so leaders see the weekly research did not happen.
      const code =
        error instanceof ConvexError && typeof error.data?.code === "string" ? error.data.code : "run_failed";
      console.error("Scheduled surveyor research did not start:", code);
      await ctx.db.insert("surveyor_research", {
        runId: `not-started-${startedAt}`, threadId: "", status: "failed", trigger: "scheduled", startedAt,
        finishedAt: startedAt, report: null, errorCode: code, cappedReason: null, credits: 0,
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
      .query("surveyor_research")
      .withIndex("by_run", (q) => q.eq("runId", run.runId))
      .unique();
    if (row === null) return null;
    if (run.error) console.error(`Surveyor research run ${run.runId} failed: ${run.error.code} ${run.error.message}`);
    await ctx.db.patch("surveyor_research", row._id, {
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
