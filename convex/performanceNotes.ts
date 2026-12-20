import { stableToken } from "./authIdentity";
import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";

async function getUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
    .unique();
}

const CATEGORY_VALIDATOR = v.union(
  v.literal("commendation"),
  v.literal("coaching"),
  v.literal("warning"),
  v.literal("review"),
  v.literal("goal"),
  v.literal("other"),
);

export const CATEGORY_LABELS: Record<string, string> = {
  commendation: "Commendation",
  coaching: "Coaching",
  warning: "Warning",
  review: "Performance Review",
  goal: "Goal",
  other: "Note",
};

export const CATEGORY_COLORS: Record<string, string> = {
  commendation: "bg-green-100 text-green-700 border-green-200",
  coaching: "bg-blue-100 text-blue-700 border-blue-200",
  warning: "bg-red-100 text-red-700 border-red-200",
  review: "bg-purple-100 text-purple-700 border-purple-200",
  goal: "bg-amber-100 text-amber-700 border-amber-200",
  other: "bg-gray-100 text-gray-700 border-gray-200",
};

export const create = mutation({
  args: {
    subjectUserId: v.id("users"),
    category: CATEGORY_VALIDATOR,
    content: v.string(),
    isPrivate: v.boolean(),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    if (user.role !== "admin") throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
    return ctx.db.insert("performance_notes", {
      ...args,
      authorUserId: user._id,
    });
  },
});

export const update = mutation({
  args: {
    id: v.id("performance_notes"),
    category: v.optional(CATEGORY_VALIDATOR),
    content: v.optional(v.string()),
    isPrivate: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    if (user.role !== "admin") throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
    const { id, ...fields } = args;
    await ctx.db.patch(id, fields);
  },
});

export const remove = mutation({
  args: { id: v.id("performance_notes") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    if (user.role !== "admin") throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
    await ctx.db.delete(args.id);
  },
});

export const listForUser = query({
  args: { subjectUserId: v.id("users") },
  handler: async (ctx, args) => {
    const caller = await getUser(ctx);
    if (!caller) return [];
    const notes = await ctx.db
      .query("performance_notes")
      .withIndex("by_subject", (q) => q.eq("subjectUserId", args.subjectUserId))
      .order("desc")
      .collect();

    // Non-admins only see non-private notes about themselves
    const visible = notes.filter((n) => {
      if (caller.role === "admin") return true;
      if (n.subjectUserId !== caller._id) return false;
      return !n.isPrivate;
    });

    return Promise.all(
      visible.map(async (n) => {
        const author = await ctx.db.get(n.authorUserId);
        return { ...n, authorName: author?.name ?? author?.email ?? "Admin" };
      })
    );
  },
});
