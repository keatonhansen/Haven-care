import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { internal } from "./_generated/api";

export const getIdentityBySecret = internalQuery({
  args: { secret: v.string() },
  handler: async (ctx, args) => {
    return ctx.db
      .query("pushIdentities")
      .withIndex("by_secret", (q) => q.eq("secret", args.secret))
      .first();
  },
});

export const storeIdentity = internalMutation({
  args: { secret: v.string(), visitorId: v.string() },
  handler: async (ctx, args) => {
    await ctx.db.insert("pushIdentities", { secret: args.secret, visitorId: args.visitorId });
  },
});

export const updateIdentityVisitorId = internalMutation({
  args: { secret: v.string(), visitorId: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.db
      .query("pushIdentities")
      .withIndex("by_secret", (q) => q.eq("secret", args.secret))
      .first();
    if (identity) await ctx.db.patch(identity._id, { visitorId: args.visitorId });
  },
});

export const deleteIdentity = internalMutation({
  args: { secret: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.db
      .query("pushIdentities")
      .withIndex("by_secret", (q) => q.eq("secret", args.secret))
      .first();
    if (identity) await ctx.db.delete(identity._id);
  },
});

// Push visitorIds are the identity subject: the part of tokenIdentifier after "|"
export function visitorIdFor(user: Doc<"users">): string | null {
  const subject = user.tokenIdentifier.split("|")[1];
  return subject ? subject : null;
}

const URGENT_ROLES = new Set(["admin", "nursing", "clinical", "med_tech"]);

/** Push an urgent alert to on-duty clinical leaders at a location. Bounded read of that location's staff. */
export async function pushUrgentToLocation(
  ctx: MutationCtx,
  locationId: Id<"locations"> | undefined,
  params: { title: string; body: string; roles?: Set<string>; excludeUserId?: Id<"users"> },
) {
  if (!locationId) return;
  const roles = params.roles ?? URGENT_ROLES;
  const staff = await ctx.db
    .query("users")
    .withIndex("by_location", (q) => q.eq("locationId", locationId))
    .take(200);
  const visitorIds = staff
    .filter((u) => u.role && roles.has(u.role) && u.isActive !== false && u._id !== params.excludeUserId)
    .map(visitorIdFor)
    .filter((id): id is string => id !== null);
  if (visitorIds.length === 0) return;
  await ctx.scheduler.runAfter(0, internal.pushNotifications.sendNotification, {
    visitorIds,
    title: params.title,
    body: params.body,
    urgency: "high",
  });
}
