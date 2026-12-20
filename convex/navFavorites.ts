import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser } from "./locationScope.ts";
import { fail } from "./maintenanceAccess.ts";
import { MAX_FAVORITES, isValidPath, moved, toggled } from "./navFavoritesLogic.ts";

const rowFor = (ctx: QueryCtx | MutationCtx, userId: Id<"users">) =>
  ctx.db.query("nav_favorites").withIndex("by_user", (q) => q.eq("userId", userId)).unique();

async function requireUser(ctx: MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Please sign in");
  return user;
}

async function save(ctx: MutationCtx, userId: Id<"users">, paths: string[]) {
  const row = await rowFor(ctx, userId);
  const updatedAt = new Date().toISOString();
  if (row) await ctx.db.patch("nav_favorites", row._id, { paths, updatedAt });
  else await ctx.db.insert("nav_favorites", { userId, paths, updatedAt });
  return paths;
}

/** The signed-in person's starred pages, in their chosen order. */
export const mine = query({
  args: {},
  handler: async (ctx): Promise<string[]> => {
    const user = await getCurrentUser(ctx);
    if (!user) return [];
    return (await rowFor(ctx, user._id))?.paths ?? [];
  },
});

export const toggle = mutation({
  args: { path: v.string() },
  handler: async (ctx, { path }) => {
    const user = await requireUser(ctx);
    if (!isValidPath(path)) return fail("BAD_REQUEST", "That page can't be starred");
    const current = (await rowFor(ctx, user._id))?.paths ?? [];
    const next = toggled(current, path);
    if (next.length > MAX_FAVORITES) return fail("BAD_REQUEST", `You can star up to ${MAX_FAVORITES} pages`);
    return save(ctx, user._id, next);
  },
});

export const move = mutation({
  args: { path: v.string(), direction: v.union(v.literal(-1), v.literal(1)) },
  handler: async (ctx, { path, direction }) => {
    const user = await requireUser(ctx);
    const current = (await rowFor(ctx, user._id))?.paths ?? [];
    return save(ctx, user._id, moved(current, path, direction));
  },
});
