import { HerculesAgents, runFinishedValidator } from "@usehercules/agents/convex";
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { components, internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel.d.ts";
import { internalMutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { mutation, query } from "./residentServer";
import { requireCorporateOrAdmin } from "./locationScope";
import { buildResidentCheckPrompt, shouldStartDailyCheck, type RosterRow } from "./residentChecksLogic";

// Resident Checker agent. Its events arrive on the shared route that
// convex/http.ts registers once for every agent (support.registerRoutes).
export const residentChecker: HerculesAgents = new HerculesAgents(components.herculesAgents, {
  agentId: "01MA7HAPKM4NXF7HQTJYXFQVSK",
  onRunFinished: internal.residentChecks.onRunFinished,
  // Each run costs credits: a leader can start at most 3 by hand per hour.
  limits: { runsPerUserPerHour: 3 },
});

// Keeps the prompt well under the agent's message size limit.
const MAX_RESIDENTS = 1000;

async function runInProgress(ctx: QueryCtx | MutationCtx): Promise<boolean> {
  const running = await ctx.db
    .query("resident_checks")
    .withIndex("by_status", (q) => q.eq("status", "running"))
    .first();
  return running !== null;
}

async function readSettings(ctx: QueryCtx | MutationCtx) {
  return await ctx.db.query("resident_check_settings").first();
}

/** Current and upcoming residents, with only the fields the agent checks. */
async function readRoster(ctx: MutationCtx): Promise<RosterRow[]> {
  const [active, upcoming, locations] = await Promise.all([
    ctx.db.query("leads").withIndex("by_stage", (q) => q.eq("stage", "moved_in")).take(MAX_RESIDENTS),
    ctx.db.query("leads").withIndex("by_stage", (q) => q.eq("stage", "approved")).take(MAX_RESIDENTS),
    ctx.db.query("locations").take(200),
  ]);
  const communityName = new Map(locations.map((l) => [l._id, l.name]));
  const toRow = (lead: Doc<"leads">, status: RosterRow["status"]): RosterRow => ({
    name: `${lead.firstName} ${lead.lastName}`.trim(),
    community: lead.locationId ? (communityName.get(lead.locationId) ?? "") : "",
    unit: lead.unitNumber ?? "",
    status,
    moveInDate: lead.moveInDate ?? "",
    moveOutDate: lead.moveOutDate ?? "",
    phone: lead.phone ?? "",
    email: lead.email ?? "",
  });
  return [...active.map((l) => toRow(l, "active")), ...upcoming.map((l) => toRow(l, "upcoming"))].slice(0, MAX_RESIDENTS);
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function errorCodeOf(error: unknown): string {
  return error instanceof ConvexError && typeof error.data?.code === "string" ? error.data.code : "run_failed";
}

/** Reports for the page, newest first. Leaders only. */
export const list = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    await requireCorporateOrAdmin(ctx);
    return await ctx.db
      .query("resident_checks")
      .withIndex("by_started_at")
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

/** Whether the daily check is on, and whether a run is going now. */
export const status = query({
  args: {},
  handler: async (ctx) => {
    await requireCorporateOrAdmin(ctx);
    const settings = await readSettings(ctx);
    return {
      // Off until a signed-in leader turns it on, so every run traces back to a signed-in person.
      dailyEnabled: settings?.enabled ?? false,
      updatedByName: settings?.updatedByName ?? null,
      running: await runInProgress(ctx),
    };
  },
});

/** Starts a check now, as the signed-in leader. */
export const runNow = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireCorporateOrAdmin(ctx);
    if (await runInProgress(ctx)) {
      throw new ConvexError({ message: "A resident check is still going.", code: "CONFLICT" });
    }
    const roster = await readRoster(ctx);
    if (roster.length === 0) {
      throw new ConvexError({ message: "There are no current residents to check yet.", code: "BAD_REQUEST" });
    }
    // send() runs the agent for the signed-in user (ctx.auth) and throws a ConvexError with an agent code on refusal.
    const { runId, threadId } = await residentChecker.send(ctx, {
      text: buildResidentCheckPrompt(roster, todayIso()),
    });
    await ctx.db.insert("resident_checks", {
      runId, threadId, status: "running", trigger: "manual",
      requestedBy: user._id, requestedByName: user.name,
      residentCount: roster.length, startedAt: new Date().toISOString(),
      report: null, errorCode: null, cappedReason: null, credits: 0,
    });
    return null;
  },
});

/** Pause or resume the daily check. */
export const setDaily = mutation({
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
    if (existing) await ctx.db.patch("resident_check_settings", existing._id, fields);
    else await ctx.db.insert("resident_check_settings", fields);
    return null;
  },
});

/** The daily cron. Skips when paused, when there are no residents, or when the last run has not ended. */
export const startScheduled = internalMutation({
  args: {},
  handler: async (ctx) => {
    const settings = await readSettings(ctx);
    const enabled = settings?.enabled ?? false;
    if (!enabled) return null;
    const roster = await readRoster(ctx);
    if (!shouldStartDailyCheck({ enabled, runInProgress: await runInProgress(ctx), residentCount: roster.length })) {
      return null;
    }
    const startedAt = new Date().toISOString();
    const base = {
      trigger: "scheduled" as const, startedAt, residentCount: roster.length,
      requestedBy: settings?.updatedBy, requestedByName: settings?.updatedByName,
      report: null, cappedReason: null, credits: 0,
    };
    try {
      // A cron has no signed-in user: the run is the app's own job, on behalf of the leader who turned it on.
      const { runId, threadId } = await residentChecker.run(ctx, { text: buildResidentCheckPrompt(roster, todayIso()) });
      await ctx.db.insert("resident_checks", { ...base, runId, threadId, status: "running", errorCode: null });
    } catch (error) {
      // Keep a visible record so leaders see the daily check did not happen.
      const code = errorCodeOf(error);
      console.error("Scheduled resident check did not start:", code);
      await ctx.db.insert("resident_checks", {
        ...base, runId: `not-started-${startedAt}`, threadId: "", status: "failed", finishedAt: startedAt, errorCode: code,
      });
    }
    return null;
  },
});

/** Called once for every finished run of this agent. Saves the report so the page can show it. */
export const onRunFinished = internalMutation({
  args: runFinishedValidator.fields,
  handler: async (ctx, run) => {
    const row = await ctx.db
      .query("resident_checks")
      .withIndex("by_run", (q) => q.eq("runId", run.runId))
      .unique();
    if (row === null) return null;
    if (run.error) console.error(`Resident check run ${run.runId} failed: ${run.error.code} ${run.error.message}`);
    await ctx.db.patch("resident_checks", row._id, {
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
