import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel.d.ts";
import { requireScope, staffScope } from "./frontDeskAccess.ts";
import { fail } from "./maintenanceAccess.ts";
import { isFeatureOn, requireFeature } from "./featureGuard.ts";
import { canAccessLocation, getCurrentUser } from "./locationScope.ts";
import { can } from "./permissionGuard.ts";
import { DAILY_LIMIT, VALUE_LABELS, countValues, rankRecipients, validateMessage, valueValidator } from "./shoutoutsLogic.ts";

const MAX_PER_MONTH = 1000;
const MAX_STAFF = 500;
const FEED_SIZE = 60;

const displayName = (u: Doc<"users">) => u.name ?? u.email ?? "Staff member";
const isActiveStaff = (u: Doc<"users">) => !!u.role && u.isActive !== false;
const isIso = (s: string) => !Number.isNaN(Date.parse(s));

/** One month of shout-outs for a community: the feed, top recipients and value counts. */
export const board = query({
  args: { locationId: v.optional(v.id("locations")), from: v.string(), to: v.string() },
  handler: async (ctx, args) => {
    const scope = await staffScope(ctx, args.locationId);
    if (!scope || !isIso(args.from) || !isIso(args.to)) return null;
    const { user, locationId } = scope;
    if (!(await isFeatureOn(ctx, locationId, "recognition"))) return null;
    const [location, items, staff] = await Promise.all([
      ctx.db.get("locations", locationId),
      ctx.db
        .query("shoutouts")
        .withIndex("by_location_and_createdAt", (q) => q.eq("locationId", locationId).gte("createdAt", args.from).lt("createdAt", args.to))
        .order("desc")
        .take(MAX_PER_MONTH),
      ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(MAX_STAFF),
    ]);
    const canModerate = await can(ctx, user, "recognition", "manage");
    return {
      locationId,
      locationName: location?.name ?? "Community",
      me: user._id,
      total: items.length,
      givers: new Set(items.map((s) => s.fromUserId)).size,
      receivedByMe: items.filter((s) => s.toUserId === user._id).length,
      highlights: rankRecipients(items),
      values: countValues(items),
      feed: items.slice(0, FEED_SIZE).map((s) => ({
        _id: s._id,
        fromName: s.fromName,
        toName: s.toName,
        toUserId: s.toUserId,
        value: s.value,
        message: s.message,
        createdAt: s.createdAt,
        canDelete: canModerate || s.fromUserId === user._id,
      })),
      team: staff
        .filter((u) => isActiveStaff(u) && u._id !== user._id)
        .map((u) => ({ _id: u._id, name: displayName(u), title: u.title ?? null }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  },
});

/** Thank a teammate. They get a notification and it shows on the community's board. */
export const give = mutation({
  args: { locationId: v.optional(v.id("locations")), toUserId: v.id("users"), value: valueValidator, message: v.string() },
  handler: async (ctx, args) => {
    const { user, locationId } = await requireScope(ctx, args.locationId);
    await requireFeature(ctx, locationId, "recognition");
    const problem = validateMessage(args.message);
    if (problem) return fail("BAD_REQUEST", problem);
    if (args.toUserId === user._id) return fail("BAD_REQUEST", "Shout-outs are for your teammates, not yourself");
    const recipient = await ctx.db.get("users", args.toUserId);
    if (!recipient || !isActiveStaff(recipient) || recipient.locationId !== locationId) {
      return fail("BAD_REQUEST", "Pick someone on this community's team");
    }

    const now = new Date();
    const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
    const recent = await ctx.db
      .query("shoutouts")
      .withIndex("by_from_user_and_createdAt", (q) => q.eq("fromUserId", user._id).gte("createdAt", dayAgo))
      .take(DAILY_LIMIT);
    if (recent.length >= DAILY_LIMIT) return fail("BAD_REQUEST", `You can give up to ${DAILY_LIMIT} shout-outs a day. Try again tomorrow.`);

    const fromName = displayName(user);
    const message = args.message.trim();
    const id = await ctx.db.insert("shoutouts", {
      locationId, fromUserId: user._id, fromName, toUserId: recipient._id, toName: displayName(recipient),
      value: args.value, message, createdAt: now.toISOString(),
    });
    await ctx.db.insert("notifications", {
      userId: recipient._id,
      type: "shoutout",
      title: `${fromName} gave you a shout-out for ${VALUE_LABELS[args.value]}`,
      body: message,
      createdBy: user._id,
    });
    return id;
  },
});

/** The giver can take a shout-out back; admins can remove anything inappropriate. */
export const remove = mutation({
  args: { id: v.id("shoutouts") },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return fail("UNAUTHENTICATED", "Please sign in");
    const item = await ctx.db.get("shoutouts", args.id);
    if (!item) return fail("NOT_FOUND", "That shout-out was already removed");
    await requireFeature(ctx, item.locationId, "recognition");
    const own = item.fromUserId === user._id;
    const moderator = canAccessLocation(user, item.locationId) && (await can(ctx, user, "recognition", "manage"));
    if (!own && !moderator) return fail("FORBIDDEN", "Only the person who gave it or an admin can remove it");
    await ctx.db.delete("shoutouts", args.id);
    return null;
  },
});
