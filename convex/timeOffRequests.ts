import { stableToken } from "./authIdentity";
import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel.d.ts";

async function getUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
    .unique();
}

const TYPE_VALIDATOR = v.union(
  v.literal("vacation"),
  v.literal("sick"),
  v.literal("personal"),
  v.literal("bereavement"),
  v.literal("unpaid"),
  v.literal("other"),
);

export const TYPE_LABELS: Record<string, string> = {
  vacation: "Vacation",
  sick: "Sick Leave",
  personal: "Personal",
  bereavement: "Bereavement",
  unpaid: "Unpaid",
  other: "Other",
};

/** Staff submit their own time-off request */
export const submit = mutation({
  args: {
    startDate: v.string(),
    endDate: v.string(),
    type: TYPE_VALIDATOR,
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    if (args.startDate > args.endDate) throw new ConvexError({ message: "Start date must be before end date", code: "BAD_REQUEST" });
    return ctx.db.insert("time_off_requests", {
      ...args,
      userId: user._id,
      status: "pending",
    });
  },
});

/** Admin cancel/delete a request */
export const remove = mutation({
  args: { id: v.id("time_off_requests") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const req = await ctx.db.get(args.id);
    if (!req) throw new ConvexError({ message: "Not found", code: "NOT_FOUND" });
    // Allow owner or admin to delete
    if (req.userId !== user._id && user.role !== "admin")
      throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
    await ctx.db.delete(args.id);
  },
});

/** Admin review (approve or deny) */
export const review = mutation({
  args: {
    id: v.id("time_off_requests"),
    status: v.union(v.literal("approved"), v.literal("denied")),
    reviewNote: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    if (user.role !== "admin") throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
    await ctx.db.patch(args.id, {
      status: args.status,
      reviewedBy: user._id,
      reviewedAt: new Date().toISOString(),
      reviewNote: args.reviewNote,
    });
  },
});

/** Get my own requests */
export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const user = await getUser(ctx);
    if (!user) return [];
    const requests = await ctx.db
      .query("time_off_requests")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .order("desc")
      .collect();
    return requests;
  },
});

/** Admin: list all pending requests with user names */
export const listPending = query({
  args: {},
  handler: async (ctx) => {
    const user = await getUser(ctx);
    if (!user) return [];
    const requests = await ctx.db
      .query("time_off_requests")
      .withIndex("by_status", (q) => q.eq("status", "pending"))
      .collect();
    return Promise.all(
      requests.map(async (r) => {
        const staff = await ctx.db.get(r.userId);
        return { ...r, staffName: staff?.name ?? staff?.email ?? "Staff", staffRole: staff?.role };
      })
    );
  },
});

/** Admin: list all requests for a specific user */
export const listForUser = query({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const caller = await getUser(ctx);
    if (!caller) return [];
    const requests = await ctx.db
      .query("time_off_requests")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .order("desc")
      .collect();
    // Attach reviewer name
    return Promise.all(
      requests.map(async (r) => {
        const reviewer = r.reviewedBy ? await ctx.db.get(r.reviewedBy) : null;
        return { ...r, reviewerName: reviewer?.name ?? reviewer?.email ?? null };
      })
    );
  },
});

/** Admin: all requests (for full view) */
export const listAll = query({
  args: {},
  handler: async (ctx) => {
    const user = await getUser(ctx);
    if (!user || user.role !== "admin") return [];
    const requests = await ctx.db.query("time_off_requests").order("desc").take(200);
    return Promise.all(
      requests.map(async (r) => {
        const staff = await ctx.db.get(r.userId);
        const reviewer = r.reviewedBy ? await ctx.db.get(r.reviewedBy) : null;
        return {
          ...r,
          staffName: staff?.name ?? staff?.email ?? "Staff",
          staffRole: staff?.role,
          reviewerName: reviewer?.name ?? reviewer?.email ?? null,
        };
      })
    );
  },
});
