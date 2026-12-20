import { stableToken } from "./authIdentity";
import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel.d.ts";

async function getUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
    .unique();
}

async function requireAdmin(ctx: QueryCtx | MutationCtx) {
  const user = await getUser(ctx);
  if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  if (user.role !== "admin") throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
  return user;
}

export const REVIEW_TYPE_LABELS: Record<string, string> = {
  "90_day": "90-Day New Hire Review",
  annual: "Annual Review",
};

const RATING_FIELDS = {
  ratingAttendance: v.optional(v.number()),
  ratingQualityOfWork: v.optional(v.number()),
  ratingTeamwork: v.optional(v.number()),
  ratingCommunication: v.optional(v.number()),
  ratingResidentCare: v.optional(v.number()),
  ratingReliability: v.optional(v.number()),
  overallRating: v.optional(v.number()),
};

export const RATING_CATEGORY_LABELS: Record<string, string> = {
  ratingAttendance: "Attendance & Punctuality",
  ratingQualityOfWork: "Quality of Work",
  ratingTeamwork: "Teamwork",
  ratingCommunication: "Communication",
  ratingResidentCare: "Resident/Client Care",
  ratingReliability: "Reliability & Initiative",
};

// ─── Admin: schedule a review ─────────────────────────────────────────────────

export const schedule = mutation({
  args: {
    subjectUserId: v.id("users"),
    reviewType: v.union(v.literal("90_day"), v.literal("annual")),
    dueDate: v.string(),
  },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    return ctx.db.insert("performance_reviews", {
      subjectUserId: args.subjectUserId,
      reviewType: args.reviewType,
      status: "scheduled",
      dueDate: args.dueDate,
      createdBy: admin._id,
    });
  },
});

export const complete = mutation({
  args: {
    id: v.id("performance_reviews"),
    ...RATING_FIELDS,
    strengths: v.optional(v.string()),
    areasForGrowth: v.optional(v.string()),
    goals: v.optional(v.string()),
    comments: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    const { id, ...fields } = args;
    const existing = await ctx.db.get(id);
    if (!existing) throw new ConvexError({ message: "Review not found", code: "NOT_FOUND" });
    await ctx.db.patch(id, {
      ...fields,
      status: "completed",
      completedDate: new Date().toISOString(),
      reviewerId: admin._id,
    });
  },
});

export const update = mutation({
  args: {
    id: v.id("performance_reviews"),
    dueDate: v.optional(v.string()),
    ...RATING_FIELDS,
    strengths: v.optional(v.string()),
    areasForGrowth: v.optional(v.string()),
    goals: v.optional(v.string()),
    comments: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const { id, ...fields } = args;
    await ctx.db.patch(id, fields);
  },
});

export const remove = mutation({
  args: { id: v.id("performance_reviews") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    await ctx.db.delete(args.id);
  },
});

export const acknowledge = mutation({
  args: { id: v.id("performance_reviews") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const review = await ctx.db.get(args.id);
    if (!review) throw new ConvexError({ message: "Review not found", code: "NOT_FOUND" });
    if (review.subjectUserId !== user._id) throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
    if (review.employeeAcknowledgedAt) return;
    await ctx.db.patch(args.id, { employeeAcknowledgedAt: new Date().toISOString() });
  },
});

// ─── Queries ───────────────────────────────────────────────────────────────────

export const listForUser = query({
  args: { subjectUserId: v.id("users") },
  handler: async (ctx, args) => {
    const caller = await getUser(ctx);
    if (!caller) return [];
    if (caller.role !== "admin" && caller._id !== args.subjectUserId) return [];

    const reviews = await ctx.db
      .query("performance_reviews")
      .withIndex("by_subject", (q) => q.eq("subjectUserId", args.subjectUserId))
      .order("desc")
      .collect();

    return Promise.all(
      reviews.map(async (r) => {
        const reviewer = r.reviewerId ? await ctx.db.get(r.reviewerId) : null;
        return { ...r, reviewerName: reviewer?.name ?? reviewer?.email ?? null };
      })
    );
  },
});

export const myReviews = query({
  args: {},
  handler: async (ctx) => {
    const user = await getUser(ctx);
    if (!user) return [];
    const reviews = await ctx.db
      .query("performance_reviews")
      .withIndex("by_subject", (q) => q.eq("subjectUserId", user._id))
      .order("desc")
      .collect();
    return Promise.all(
      reviews.map(async (r) => {
        const reviewer = r.reviewerId ? await ctx.db.get(r.reviewerId) : null;
        return { ...r, reviewerName: reviewer?.name ?? reviewer?.email ?? null };
      })
    );
  },
});

// Admin: all reviews across staff, newest due first, with staff names
export const listAll = query({
  args: {},
  handler: async (ctx): Promise<
    Array<{
      _id: Id<"performance_reviews">;
      _creationTime: number;
      subjectUserId: Id<"users">;
      subjectName: string;
      subjectRole?: string;
      reviewType: "90_day" | "annual";
      status: "scheduled" | "completed";
      dueDate: string;
      completedDate?: string;
      overallRating?: number;
    }>
  > => {
    const admin = await getUser(ctx);
    if (!admin || admin.role !== "admin") return [];

    const reviews = await ctx.db.query("performance_reviews").collect();
    const usersById = new Map<string, { name?: string; role?: string }>();
    for (const r of reviews) {
      if (!usersById.has(r.subjectUserId)) {
        const u = await ctx.db.get(r.subjectUserId);
        usersById.set(r.subjectUserId, { name: u?.name ?? u?.email ?? "Unknown", role: u?.role });
      }
    }

    return reviews
      .map((r) => {
        const u = usersById.get(r.subjectUserId);
        return {
          _id: r._id,
          _creationTime: r._creationTime,
          subjectUserId: r.subjectUserId,
          subjectName: u?.name ?? "Unknown",
          subjectRole: u?.role,
          reviewType: r.reviewType,
          status: r.status,
          dueDate: r.dueDate,
          completedDate: r.completedDate,
          overallRating: r.overallRating,
        };
      })
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === "scheduled" ? -1 : 1;
        return a.dueDate < b.dueDate ? -1 : 1;
      });
  },
});
