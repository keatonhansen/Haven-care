import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, mutation, query } from "./_generated/server";
import { getCurrentUser, requireCorporateOrAdmin } from "./locationScope";
import {
  buildDigestPrompt,
  buildSupportPrompt,
  RUNS_PER_USER_PER_HOUR,
  shouldStartDigest,
  validateIssue,
} from "./techSupportLogic";

// Tech Support answers come from OpenRouter's free models (convex/techSupportAi.ts), so they cost no credits.

/** The signed-in user's own requests, newest first. */
export const listMine = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) throw new ConvexError({ message: "Sign in to see your requests.", code: "UNAUTHENTICATED" });
    return await ctx.db
      .query("tech_support_requests")
      .withIndex("by_user_and_created_at", (q) => q.eq("userId", user._id))
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

/** Saves the issue and starts the free model right away, for the signed-in user. */
export const submit = mutation({
  args: { issue: v.string(), timeZone: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) throw new ConvexError({ message: "Sign in to ask Tech Support.", code: "sign_in_required" });
    const checked = validateIssue(args.issue);
    if (!checked.ok) throw new ConvexError({ message: checked.message, code: "BAD_REQUEST" });
    // Free models have a shared daily cap: one person can ask at most 5 times an hour.
    const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const recent = await ctx.db
      .query("tech_support_requests")
      .withIndex("by_user_and_created_at", (q) => q.eq("userId", user._id).gte("createdAt", hourAgo))
      .take(RUNS_PER_USER_PER_HOUR);
    if (recent.length >= RUNS_PER_USER_PER_HOUR) {
      throw new ConvexError({ message: "Too many requests this hour.", code: "end_user_rate_limited" });
    }
    if (recent.some((r) => r.status === "running")) {
      throw new ConvexError({ message: "Last issue still running.", code: "thread_busy" });
    }
    const runId = crypto.randomUUID();
    await ctx.db.insert("tech_support_requests", {
      userId: user._id,
      issue: checked.issue,
      runId,
      threadId: "",
      status: "running",
      createdAt: new Date().toISOString(),
      answer: null,
      errorCode: null,
      cappedReason: null,
      credits: 0,
    });
    await ctx.scheduler.runAfter(0, internal.techSupportAi.generate, {
      runId,
      prompt: buildSupportPrompt(checked.issue, args.timeZone?.slice(0, 64)),
    });
    return null;
  },
});

/** Saves the finished answer (or error code) on the matching request or digest row. */
export const finishRun = internalMutation({
  args: { runId: v.string(), answer: v.union(v.string(), v.null()), errorCode: v.union(v.string(), v.null()) },
  handler: async (ctx, args) => {
    const fields = {
      status: args.answer ? ("completed" as const) : ("failed" as const),
      finishedAt: new Date().toISOString(),
      errorCode: args.errorCode,
    };
    const row = await ctx.db
      .query("tech_support_requests")
      .withIndex("by_run", (q) => q.eq("runId", args.runId))
      .unique();
    if (row !== null) {
      await ctx.db.patch("tech_support_requests", row._id, { ...fields, answer: args.answer });
      return null;
    }
    const digest = await ctx.db
      .query("tech_support_digests")
      .withIndex("by_run", (q) => q.eq("runId", args.runId))
      .unique();
    if (digest !== null) await ctx.db.patch("tech_support_digests", digest._id, { ...fields, digest: args.answer });
    return null;
  },
});

/** Daily reviews of staff issues, newest first. Leaders only. */
export const listDigests = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    await requireCorporateOrAdmin(ctx);
    return await ctx.db
      .query("tech_support_digests")
      .withIndex("by_started_at")
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

const DIGEST_MAX_ISSUES = 50;

/**
 * The daily cron. Reviews the issues signed-in staff submitted in the last 24 hours.
 * Skips when there were none, or when the last review has not ended.
 */
export const startDailyDigest = internalMutation({
  args: {},
  handler: async (ctx) => {
    const startedAt = new Date().toISOString();
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const recent = await ctx.db
      .query("tech_support_requests")
      .withIndex("by_created_at", (q) => q.gte("createdAt", since))
      .take(DIGEST_MAX_ISSUES);
    const running = await ctx.db
      .query("tech_support_digests")
      .withIndex("by_status", (q) => q.eq("status", "running"))
      .first();
    if (!shouldStartDigest({ issueCount: recent.length, digestInProgress: running !== null })) return null;
    const runId = crypto.randomUUID();
    await ctx.db.insert("tech_support_digests", {
      runId,
      threadId: "",
      status: "running",
      startedAt,
      issueCount: recent.length,
      digest: null,
      errorCode: null,
      cappedReason: null,
      credits: 0,
    });
    await ctx.scheduler.runAfter(0, internal.techSupportAi.generate, {
      runId,
      prompt: buildDigestPrompt(recent.map((r) => r.issue)),
    });
    return null;
  },
});
