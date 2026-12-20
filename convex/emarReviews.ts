import { ConvexError, v } from "convex/values";
import { runFinishedValidator } from "@usehercules/agents/convex";
import { internalMutation } from "./_generated/server";
import { mutation, query } from "./residentServer";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { internal } from "./_generated/api";
import { emarReviewer } from "./emarReviewAgent.ts";
import { canAccessLocation, getCurrentUser } from "./locationScope.ts";
import { can, requireLevel } from "./permissionGuard.ts";
import { addDays, communityTimeZone, dayInZone } from "./webInquiryLogic.ts";
import {
  MAX_LOOKBACK_DAYS, MAX_MANUAL_PER_DAY, buildReviewPrompt, isReviewableDay, reviewErrorMessage,
  shortName, undocumentedWindows, type DoseLine,
} from "./emarReviewLogic.ts";

const RECENT = 20;
const DAY_MS = 86_400_000;

async function requireReviewer(ctx: QueryCtx | MutationCtx, locationId: Id<"locations">) {
  const user = await getCurrentUser(ctx);
  if (!user) throw new ConvexError({ message: "Sign in to use the AI reviewer", code: "UNAUTHENTICATED" });
  await requireLevel(ctx, user, "med_safety", "edit", "You don't have access to Med Safety");
  if (!canAccessLocation(user, locationId)) {
    throw new ConvexError({ message: "You don't have access to this community", code: "FORBIDDEN" });
  }
  return user;
}

const today = (location: Doc<"locations">, now: number) => dayInZone(now, communityTimeZone(location.slug));

function describe(admin: Doc<"med_administrations">): string | null {
  const parts = [
    admin.refusalReason && `refused: ${admin.refusalReason}`,
    admin.rnNotified === false && "RN not notified",
    admin.rnNotified === true && "RN notified",
    admin.prnReason && `PRN reason: ${admin.prnReason}`,
    admin.prnEffectiveness && `effect: ${admin.prnEffectiveness}`,
    admin.status === "given" && admin.timeWindow === "prn" && !admin.prnEffectiveness && "no PRN follow-up",
    admin.note && `note: ${admin.note}`,
  ].filter((p): p is string => typeof p === "string");
  return parts.length ? parts.join("; ") : null;
}

const activeOn = (med: Doc<"medications">, day: string) =>
  (!med.startDate || med.startDate.slice(0, 10) <= day) && (!med.endDate || med.endDate.slice(0, 10) >= day);

/** Every charted dose for the community's day, plus scheduled doses nobody charted. Bounded per resident. */
async function collectDoses(ctx: QueryCtx, locationId: Id<"locations">, day: string): Promise<DoseLine[]> {
  const residents = await ctx.db
    .query("leads")
    .withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "moved_in"))
    .take(300);
  const lines: DoseLine[] = [];
  for (const r of residents) {
    const [meds, admins] = await Promise.all([
      ctx.db.query("medications").withIndex("by_lead_and_active", (q) => q.eq("leadId", r._id).eq("isActive", true)).take(60),
      ctx.db.query("med_administrations").withIndex("by_lead_and_date", (q) => q.eq("leadId", r._id).eq("date", day)).take(200),
    ]);
    const medsById = new Map(meds.map((m) => [m._id, m]));
    const resident = shortName(r.firstName, r.lastName);
    const label = (m: Doc<"medications">) => `${m.name} ${m.dose} (${m.route})`;
    for (const a of admins) {
      const med = medsById.get(a.medicationId) ?? (await ctx.db.get("medications", a.medicationId));
      if (!med) continue;
      lines.push({
        resident, medication: label(med), type: med.type, controlled: med.isControlled === true,
        timeWindow: a.timeWindow, status: a.status, administeredAt: a.administeredAt ?? null, detail: describe(a),
      });
    }
    for (const med of meds) {
      if (med.type !== "scheduled" || !activeOn(med, day)) continue;
      const charted = new Set(admins.filter((a) => a.medicationId === med._id).map((a) => a.timeWindow));
      for (const w of undocumentedWindows(med.timeWindows, charted)) {
        lines.push({
          resident, medication: label(med), type: "scheduled", controlled: med.isControlled === true,
          timeWindow: w, status: "not_documented", administeredAt: null, detail: null,
        });
      }
    }
  }
  return lines;
}

async function recentReviews(ctx: QueryCtx, locationId: Id<"locations">, sinceIso: string) {
  return ctx.db
    .query("emar_ai_reviews")
    .withIndex("by_location_and_created", (q) => q.eq("locationId", locationId).gte("createdAt", sinceIso))
    .order("desc")
    .take(50);
}

const isGoing = (r: Doc<"emar_ai_reviews">) => r.status === "queued" || r.status === "running";

/** Builds the prompt, starts the run, and saves the row. Failures to start are saved, not thrown. */
async function startReview(
  ctx: MutationCtx,
  opts: { location: Doc<"locations">; user: Doc<"users">; day: string; trigger: "manual" | "scheduled"; now: number },
) {
  const lines = await collectDoses(ctx, opts.location._id, opts.day);
  const text = buildReviewPrompt({
    communityName: opts.location.name,
    day: opts.day,
    timeZone: communityTimeZone(opts.location.slug),
    dayComplete: opts.day < today(opts.location, opts.now),
    lines,
  });
  const createdAt = new Date(opts.now).toISOString();
  const reviewId = await ctx.db.insert("emar_ai_reviews", {
    locationId: opts.location._id, requestedBy: opts.user._id, trigger: opts.trigger, reviewDate: opts.day,
    status: "queued", doseCount: lines.length, summary: null, errorCode: null, createdAt,
  });
  try {
    // Manual runs carry the staff member's own sign-in. A scheduled function has no sign-in
    // session, so it runs as the app's job after re-checking the owner's access.
    const started = opts.trigger === "manual"
      ? await emarReviewer.send(ctx, { text })
      : await emarReviewer.run(ctx, { text });
    await ctx.db.patch("emar_ai_reviews", reviewId, { status: "running", runId: started.runId, threadId: started.threadId });
  } catch (err) {
    const code = err instanceof ConvexError && typeof err.data?.code === "string" ? err.data.code : "send_failed";
    await ctx.db.patch("emar_ai_reviews", reviewId, { status: "failed", errorCode: code, finishedAt: createdAt });
  }
  return reviewId;
}

// ─── Public ──────────────────────────────────────────────────────────────────

export const runNow = mutation({
  args: { locationId: v.id("locations"), day: v.string() },
  handler: async (ctx, args) => {
    const user = await requireReviewer(ctx, args.locationId);
    const location = await ctx.db.get("locations", args.locationId);
    if (!location) throw new ConvexError({ message: "Community not found", code: "NOT_FOUND" });
    const now = Date.now();
    const todayDay = today(location, now);
    if (!isReviewableDay(args.day, todayDay, addDays(todayDay, -MAX_LOOKBACK_DAYS))) {
      throw new ConvexError({ message: `Pick a day in the last ${MAX_LOOKBACK_DAYS} days`, code: "BAD_REQUEST" });
    }
    const recent = await recentReviews(ctx, args.locationId, new Date(now - DAY_MS).toISOString());
    if (recent.some(isGoing)) {
      throw new ConvexError({ message: "A review is already running. Wait for it to finish.", code: "CONFLICT" });
    }
    if (recent.filter((r) => r.trigger === "manual").length >= MAX_MANUAL_PER_DAY) {
      throw new ConvexError({ message: `Up to ${MAX_MANUAL_PER_DAY} reviews a day per community. Try again tomorrow.`, code: "CONFLICT" });
    }
    return await startReview(ctx, { location, user, day: args.day, trigger: "manual", now });
  },
});

export const list = query({
  args: { locationId: v.id("locations") },
  handler: async (ctx, args) => {
    await requireReviewer(ctx, args.locationId);
    const rows = await ctx.db
      .query("emar_ai_reviews")
      .withIndex("by_location_and_created", (q) => q.eq("locationId", args.locationId))
      .order("desc")
      .take(RECENT);
    const names = new Map<Id<"users">, string>();
    for (const id of new Set(rows.map((r) => r.requestedBy))) {
      names.set(id, (await ctx.db.get("users", id))?.name ?? "Staff member");
    }
    return rows.map((r) => ({
      _id: r._id, trigger: r.trigger, reviewDate: r.reviewDate, status: r.status, doseCount: r.doseCount,
      summary: r.summary, createdAt: r.createdAt, finishedAt: r.finishedAt ?? null,
      requestedByName: names.get(r.requestedBy) ?? "Staff member",
      errorMessage: r.status === "failed" ? reviewErrorMessage(r.errorCode) : null,
    }));
  },
});

export const getSchedule = query({
  args: { locationId: v.id("locations") },
  handler: async (ctx, args) => {
    const user = await requireReviewer(ctx, args.locationId);
    const row = await ctx.db.query("emar_ai_review_schedules").withIndex("by_location", (q) => q.eq("locationId", args.locationId)).first();
    const owner = row ? await ctx.db.get("users", row.ownerId) : null;
    return {
      enabled: !!row,
      ownerName: owner?.name ?? null,
      canManage: await can(ctx, user, "med_safety", "manage"),
    };
  },
});

export const setSchedule = mutation({
  args: { locationId: v.id("locations"), enabled: v.boolean() },
  handler: async (ctx, args) => {
    const user = await requireReviewer(ctx, args.locationId);
    await requireLevel(ctx, user, "med_safety", "manage", "Only nurses can change the daily review");
    const existing = await ctx.db.query("emar_ai_review_schedules").withIndex("by_location", (q) => q.eq("locationId", args.locationId)).take(5);
    for (const row of existing) await ctx.db.delete("emar_ai_review_schedules", row._id);
    if (args.enabled) {
      await ctx.db.insert("emar_ai_review_schedules", { locationId: args.locationId, ownerId: user._id, enabledAt: new Date().toISOString() });
    }
    return null;
  },
});

// ─── Internal ────────────────────────────────────────────────────────────────

/** Daily cron: fans out one bounded job per community that turned the review on. */
export const startScheduled = internalMutation({
  args: {},
  handler: async (ctx) => {
    const schedules = await ctx.db.query("emar_ai_review_schedules").take(100);
    for (const s of schedules) {
      await ctx.scheduler.runAfter(0, internal.emarReviews.runScheduledForLocation, { scheduleId: s._id });
    }
    return null;
  },
});

/** Reviews yesterday (a complete day) for one community, for the staff member who turned it on. */
export const runScheduledForLocation = internalMutation({
  args: { scheduleId: v.id("emar_ai_review_schedules") },
  handler: async (ctx, args) => {
    const schedule = await ctx.db.get("emar_ai_review_schedules", args.scheduleId);
    if (!schedule) return null;
    const location = await ctx.db.get("locations", schedule.locationId);
    if (!location || location.isActive === false) return null;
    const now = Date.now();
    const day = addDays(today(location, now), -1);
    const recent = await recentReviews(ctx, location._id, new Date(now - 2 * DAY_MS).toISOString());
    // Never start a second paid run for the same day
    if (recent.some((r) => r.trigger === "scheduled" && r.reviewDate === day)) return null;
    const owner = await ctx.db.get("users", schedule.ownerId);
    const allowed = !!owner && canAccessLocation(owner, location._id) && (await can(ctx, owner, "med_safety", "edit"));
    if (!owner || !allowed) {
      await ctx.db.insert("emar_ai_reviews", {
        locationId: location._id, requestedBy: schedule.ownerId, trigger: "scheduled", reviewDate: day,
        status: "failed", doseCount: 0, summary: null, errorCode: "owner_no_access",
        createdAt: new Date(now).toISOString(), finishedAt: new Date(now).toISOString(),
      });
      return null;
    }
    await startReview(ctx, { location, user: owner, day, trigger: "scheduled", now });
    return null;
  },
});

/** Called once for every finished run of this agent: saves the reply or the failure. */
export const onRunFinished = internalMutation({
  args: runFinishedValidator.fields,
  handler: async (ctx, run) => {
    const review = await ctx.db.query("emar_ai_reviews").withIndex("by_run", (q) => q.eq("runId", run.runId)).unique();
    if (!review) return null;
    await ctx.db.patch("emar_ai_reviews", review._id, {
      status: run.status,
      summary: run.output,
      errorCode: run.status === "failed" ? (run.error?.code ?? "run_failed") : null,
      finishedAt: new Date().toISOString(),
    });
    return null;
  },
});
