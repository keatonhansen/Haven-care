import { stableToken } from "./authIdentity";
import { mutation, query, internalQuery } from "./_generated/server";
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

export const get = query({
  args: { key: v.string() },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return null;
    const row = await ctx.db
      .query("app_settings")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .unique();
    return row?.value ?? null;
  },
});

export const getMultiple = query({
  args: { keys: v.array(v.string()) },
  handler: async (ctx, args): Promise<Record<string, string>> => {
    const user = await getUser(ctx);
    if (!user) return {};
    const result: Record<string, string> = {};
    for (const key of args.keys) {
      const row = await ctx.db
        .query("app_settings")
        .withIndex("by_key", (q) => q.eq("key", key))
        .unique();
      if (row) result[key] = row.value;
    }
    return result;
  },
});

// Internal version for use in actions
export const getInternal = internalQuery({
  args: { key: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("app_settings")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .unique();
    return row?.value ?? null;
  },
});

export const set = mutation({
  args: { key: v.string(), value: v.string() },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    if (user.role !== "admin")
      throw new ConvexError({ message: "Only admins can change settings", code: "FORBIDDEN" });

    const existing = await ctx.db
      .query("app_settings")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, { value: args.value, updatedBy: user._id });
    } else {
      await ctx.db.insert("app_settings", {
        key: args.key,
        value: args.value,
        updatedBy: user._id,
      });
    }
  },
});
