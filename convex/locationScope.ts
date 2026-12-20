import { stableToken } from "./authIdentity";
import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";

export async function getCurrentUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
    .unique();
}

export function isCorporate(user: Doc<"users">): boolean {
  return user.role === "corporate";
}

// Corporate sees every location. Everyone else only sees their own assigned location.
// Records with no locationId (legacy data) or staff with no locationId assigned are
// treated as inaccessible for non-corporate users, so nothing leaks silently.
export function canAccessLocation(user: Doc<"users">, locationId: Id<"locations"> | undefined): boolean {
  if (isCorporate(user)) return true;
  return !!user.locationId && !!locationId && locationId === user.locationId;
}

/** Where a user lands when no community is requested: their own, or a corporate user's chosen home. */
export function defaultLocation(user: Doc<"users">): Id<"locations"> | undefined {
  return user.locationId ?? (isCorporate(user) ? user.homeLocationId : undefined);
}

/**
 * The community a page should show: the requested one (if allowed), else the user's own or home,
 * else (corporate with none picked) the first community.
 */
export async function resolveLocation(
  ctx: QueryCtx | MutationCtx,
  user: Doc<"users">,
  requested: Id<"locations"> | undefined,
): Promise<Id<"locations"> | null> {
  const id = requested ?? defaultLocation(user) ?? (isCorporate(user) ? (await ctx.db.query("locations").first())?._id : undefined);
  return id && canAccessLocation(user, id) ? id : null;
}

export async function requireCorporateOrAdmin(ctx: QueryCtx | MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  if (user.role !== "corporate" && user.role !== "admin") {
    throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
  }
  return user;
}
