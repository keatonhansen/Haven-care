import { HerculesAgents, runFinishedValidator } from "@usehercules/agents/convex";
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { components, internal } from "./_generated/api";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { getCurrentUser } from "./locationScope";
import {
  MAX_POST_LENGTH, REVIEW_STATES, canMoveReview, canUseSocialMedia, shouldStartDailySocialPost, socialDailyPrompt,
} from "./socialMediaLogic";

const reviewValidator = v.union(...REVIEW_STATES.map((s) => v.literal(s)));

/** A readable date for the prompt. The cron runs at 13:29 UTC, when the UTC date matches Utah's. */
function todayLabel(): string {
  return new Date().toLocaleDateString("en-US", {
    weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC",
  });
}

// Social Media Content Assistant agent. Its events arrive on the shared route that
// convex/http.ts registers once for every agent (support.registerRoutes).
export const socialAgent: HerculesAgents = new HerculesAgents(components.herculesAgents, {
  agentId: "01MA7HE7BMX2KZ0K116XP0GN61",
  onRunFinished: internal.socialMedia.onRunFinished,
  // Each run costs credits: one person can start at most 3 by hand per hour.
  limits: { runsPerUserPerHour: 3 },
});

async function requireSocialUser(ctx: QueryCtx | MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) throw new ConvexError({ message: "Sign in to use the social media assistant.", code: "UNAUTHENTICATED" });
  if (!canUseSocialMedia(user.role)) {
    throw new ConvexError({ message: "Only leaders and the marketing team can use this.", code: "FORBIDDEN" });
  }
  return user;
}

async function runInProgress(ctx: QueryCtx | MutationCtx): Promise<boolean> {
  const running = await ctx.db
    .query("social_media_plans")
    .withIndex("by_status", (q) => q.eq("status", "running"))
    .first();
  return running !== null;
}

async function readSettings(ctx: QueryCtx | MutationCtx) {
  return await ctx.db.query("social_media_settings").first();
}

/** Saved posts for the page, newest first, optionally only one review state. */
export const list = query({
  args: { paginationOpts: paginationOptsValidator, review: v.optional(reviewValidator) },
  handler: async (ctx, args) => {
    await requireSocialUser(ctx);
    const review = args.review;
    const base = review
      ? ctx.db.query("social_media_plans").withIndex("by_review_and_started_at", (q) => q.eq("review", review))
      : ctx.db.query("social_media_plans").withIndex("by_started_at");
    return await base.order("desc").paginate(args.paginationOpts);
  },
});

/** Whether the daily post is on, and whether a run is going now. */
export const status = query({
  args: {},
  handler: async (ctx) => {
    await requireSocialUser(ctx);
    const settings = await readSettings(ctx);
    return {
      // Off until a signed-in person turns it on, so every scheduled run traces back to them.
      dailyEnabled: settings?.enabled ?? false,
      updatedByName: settings?.updatedByName ?? null,
      running: await runInProgress(ctx),
    };
  },
});

/** Drafts a post now, as the signed-in user. `day` is the user's local date, e.g. "Monday, December 21, 2026". */
export const runNow = mutation({
  args: { day: v.string() },
  handler: async (ctx, args) => {
    const user = await requireSocialUser(ctx);
    if (await runInProgress(ctx)) {
      throw new ConvexError({ message: "A post is still being written.", code: "CONFLICT" });
    }
    // send() reads the signed-in user from ctx.auth and throws a ConvexError with an agent code on refusal.
    const day = args.day.trim().slice(0, 60) || todayLabel();
    const { runId, threadId } = await socialAgent.send(ctx, { text: socialDailyPrompt(day) });
    await ctx.db.insert("social_media_plans", {
      runId,
      threadId,
      status: "running",
      trigger: "manual",
      requestedBy: user._id,
      requestedByName: user.name,
      startedAt: new Date().toISOString(),
      plan: null,
      errorCode: null,
      cappedReason: null,
      credits: 0,
    });
    return null;
  },
});

/** Pause or resume the daily post. */
export const setDaily = mutation({
  args: { enabled: v.boolean() },
  handler: async (ctx, args) => {
    const user = await requireSocialUser(ctx);
    const fields = {
      enabled: args.enabled,
      updatedBy: user._id,
      updatedByName: user.name,
      updatedAt: new Date().toISOString(),
    };
    const existing = await readSettings(ctx);
    if (existing) await ctx.db.patch("social_media_settings", existing._id, fields);
    else await ctx.db.insert("social_media_settings", fields);
    return null;
  },
});

/** The daily cron. Skips when paused or when the last run has not ended (a second run is charged). */
export const startScheduled = internalMutation({
  args: {},
  handler: async (ctx) => {
    const settings = await readSettings(ctx);
    const enabled = settings?.enabled ?? false;
    if (!shouldStartDailySocialPost({ enabled, runInProgress: await runInProgress(ctx) })) return null;
    const startedAt = new Date().toISOString();
    try {
      const { runId, threadId } = await socialAgent.run(ctx, { text: socialDailyPrompt(todayLabel()) });
      await ctx.db.insert("social_media_plans", {
        runId, threadId, status: "running", trigger: "scheduled", startedAt,
        requestedBy: settings?.updatedBy, requestedByName: settings?.updatedByName,
        plan: null, errorCode: null, cappedReason: null, credits: 0,
      });
    } catch (error) {
      // Keep a visible record so the team sees today's post did not happen.
      const code =
        error instanceof ConvexError && typeof error.data?.code === "string" ? error.data.code : "run_failed";
      console.error("Scheduled social media plan did not start:", code);
      await ctx.db.insert("social_media_plans", {
        runId: `not-started-${startedAt}`, threadId: "", status: "failed", trigger: "scheduled", startedAt,
        finishedAt: startedAt, plan: null, errorCode: code, cappedReason: null, credits: 0,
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
      .query("social_media_plans")
      .withIndex("by_run", (q) => q.eq("runId", run.runId))
      .unique();
    if (row === null) return null;
    if (run.error) console.error(`Social media run ${run.runId} failed: ${run.error.code} ${run.error.message}`);
    await ctx.db.patch("social_media_plans", row._id, {
      status: run.status,
      finishedAt: new Date().toISOString(),
      plan: run.output,
      errorCode: run.error?.code ?? null,
      cappedReason: run.cappedReason ?? null,
      credits: run.usage?.credits ?? 0,
      // A draft with text goes straight to the marketing director's review queue.
      ...(run.output ? { review: "needs_review" as const, finalPost: run.output } : {}),
    });
    return null;
  },
});

async function getPlan(ctx: MutationCtx, id: string) {
  const planId = ctx.db.normalizeId("social_media_plans", id);
  const plan = planId ? await ctx.db.get("social_media_plans", planId) : null;
  if (!plan || !plan.review) throw new ConvexError({ message: "That post was not found.", code: "NOT_FOUND" });
  return { plan, review: plan.review };
}

/** Save the marketing director's edits to the ready-to-copy post. */
export const saveFinal = mutation({
  args: { id: v.string(), finalPost: v.string() },
  handler: async (ctx, args) => {
    const user = await requireSocialUser(ctx);
    const { plan, review } = await getPlan(ctx, args.id);
    const text = args.finalPost.trim();
    if (!text) throw new ConvexError({ message: "The post can't be empty.", code: "BAD_REQUEST" });
    if (text.length > MAX_POST_LENGTH) throw new ConvexError({ message: "The post is too long.", code: "BAD_REQUEST" });
    if (review === "posted") throw new ConvexError({ message: "This post is already marked posted.", code: "CONFLICT" });
    await ctx.db.patch("social_media_plans", plan._id, {
      finalPost: text, reviewedByName: user.name, reviewedAt: new Date().toISOString(),
    });
    return null;
  },
});

/** Approve, ask for changes, mark posted, or undo a step. */
export const setReview = mutation({
  args: { id: v.string(), review: reviewValidator, note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireSocialUser(ctx);
    const { plan, review } = await getPlan(ctx, args.id);
    if (!canMoveReview(review, args.review)) {
      throw new ConvexError({ message: "That step isn't available for this post.", code: "BAD_REQUEST" });
    }
    await ctx.db.patch("social_media_plans", plan._id, {
      review: args.review,
      reviewNote: args.note?.trim().slice(0, 1000) || undefined,
      reviewedByName: user.name,
      reviewedAt: new Date().toISOString(),
    });
    return null;
  },
});

/** How many posts wait for the marketing director (capped so the badge stays cheap). */
export const reviewCounts = query({
  args: {},
  handler: async (ctx) => {
    await requireSocialUser(ctx);
    const count = async (review: "needs_review" | "approved") =>
      (await ctx.db.query("social_media_plans")
        .withIndex("by_review_and_started_at", (q) => q.eq("review", review)).take(100)).length;
    return { needsReview: await count("needs_review"), approved: await count("approved") };
  },
});
