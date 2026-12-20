import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel.d.ts";
import { getCurrentUser, isCorporate, canAccessLocation } from "./locationScope.ts";

async function requireAuth(ctx: QueryCtx | MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  return user;
}

function canManage(role: string | undefined) {
  return role === "admin" || role === "corporate" || role === "nursing" || role === "clinical" || role === "front_desk";
}

// Announcements with no locationId are company-wide and visible to every location.
// Ones with a locationId are only visible to staff at that location (and corporate).
function canAccessAnnouncement(user: Doc<"users">, announcement: Doc<"announcements">): boolean {
  if (!announcement.locationId) return true;
  return canAccessLocation(user, announcement.locationId);
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireAuth(ctx);
    const now = new Date().toISOString();

    const all = await ctx.db.query("announcements").order("desc").collect();

    // Filter out expired and scope to the caller's location (corporate sees all)
    const active = all.filter((a) => (!a.expiresAt || a.expiresAt > now) && canAccessAnnouncement(user, a));

    // Sort: pinned first, then by creation time
    active.sort((a, b) => {
      if (a.pinned && !b.pinned) return -1;
      if (!a.pinned && b.pinned) return 1;
      return b._creationTime - a._creationTime;
    });

    // Check which ones this user has read
    const reads = await ctx.db
      .query("announcement_reads")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .collect();
    const readSet = new Set(reads.map((r) => r.announcementId));

    const creator = await Promise.all(
      active.map(async (a) => {
        const c = await ctx.db.get(a.createdBy);
        return { ...a, creatorName: c?.name ?? "Unknown", isRead: readSet.has(a._id) };
      }),
    );

    return creator;
  },
});

export const unreadCount = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireAuth(ctx);
    const now = new Date().toISOString();

    const all = await ctx.db.query("announcements").order("desc").collect();
    const active = all.filter((a) => (!a.expiresAt || a.expiresAt > now) && canAccessAnnouncement(user, a));

    const reads = await ctx.db
      .query("announcement_reads")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .collect();
    const readSet = new Set(reads.map((r) => r.announcementId));

    return active.filter((a) => !readSet.has(a._id)).length;
  },
});

export const markRead = mutation({
  args: { announcementId: v.id("announcements") },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    const existing = await ctx.db
      .query("announcement_reads")
      .withIndex("by_user_and_announcement", (q) =>
        q.eq("userId", user._id).eq("announcementId", args.announcementId),
      )
      .unique();
    if (!existing) {
      await ctx.db.insert("announcement_reads", {
        announcementId: args.announcementId,
        userId: user._id,
        readAt: new Date().toISOString(),
      });
    }
  },
});

export const create = mutation({
  args: {
    title: v.string(),
    body: v.string(),
    pinned: v.optional(v.boolean()),
    expiresAt: v.optional(v.string()),
    audience: v.optional(v.string()),
    // Corporate can post company-wide (omit) or scope to one location. Location staff
    // always post to their own location.
    locationId: v.optional(v.id("locations")),
  },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    if (!canManage(user.role)) {
      throw new ConvexError({ message: "Not authorized", code: "FORBIDDEN" });
    }
    const locationId = isCorporate(user) ? args.locationId : user.locationId;
    return await ctx.db.insert("announcements", { ...args, locationId, createdBy: user._id });
  },
});

export const update = mutation({
  args: {
    id: v.id("announcements"),
    title: v.string(),
    body: v.string(),
    pinned: v.optional(v.boolean()),
    expiresAt: v.optional(v.string()),
    audience: v.optional(v.string()),
    locationId: v.optional(v.id("locations")),
  },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    if (!canManage(user.role)) {
      throw new ConvexError({ message: "Not authorized", code: "FORBIDDEN" });
    }
    const existing = await ctx.db.get(args.id);
    if (!existing) throw new ConvexError({ message: "Announcement not found", code: "NOT_FOUND" });
    if (!canAccessAnnouncement(user, existing)) {
      throw new ConvexError({ message: "Not authorized for this location", code: "FORBIDDEN" });
    }
    const { id, ...fields } = args;
    const locationId = isCorporate(user) ? fields.locationId : user.locationId;
    await ctx.db.patch(id, { ...fields, locationId, updatedBy: user._id });
  },
});

export const remove = mutation({
  args: { id: v.id("announcements") },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    if (!canManage(user.role)) {
      throw new ConvexError({ message: "Not authorized", code: "FORBIDDEN" });
    }
    const existing = await ctx.db.get(args.id);
    if (!existing) throw new ConvexError({ message: "Announcement not found", code: "NOT_FOUND" });
    if (!canAccessAnnouncement(user, existing)) {
      throw new ConvexError({ message: "Not authorized for this location", code: "FORBIDDEN" });
    }
    // Remove all reads too
    const reads = await ctx.db
      .query("announcement_reads")
      .withIndex("by_announcement", (q) => q.eq("announcementId", args.id))
      .collect();
    await Promise.all(reads.map((r) => ctx.db.delete(r._id)));
    await ctx.db.delete(args.id);
  },
});
