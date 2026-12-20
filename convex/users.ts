import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { ConvexError } from "convex/values";

export const updateCurrentUser = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const existing = await ctx.db
      .query("users")
      .withIndex("by_token", (q) =>
        q.eq("tokenIdentifier", identity.tokenIdentifier),
      )
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, {
        name: identity.name,
        email: identity.email,
      });
      return existing._id;
    }

    const userId = await ctx.db.insert("users", {
      tokenIdentifier: identity.tokenIdentifier,
      name: identity.name,
      email: identity.email,
      // No role until an administrator assigns one: a new account sees no resident data (security milestone)
    });
    return userId;
  },
});

export const getCurrentUser = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    return await ctx.db
      .query("users")
      .withIndex("by_token", (q) =>
        q.eq("tokenIdentifier", identity.tokenIdentifier),
      )
      .unique();
  },
});

/** Corporate users choose the community pages open on. Pass nothing to go back to all communities. */
export const setHomeLocation = mutation({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError({ message: "Please sign in", code: "UNAUTHENTICATED" });
    const user = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
      .unique();
    if (!user) throw new ConvexError({ message: "User not found", code: "NOT_FOUND" });
    if (user.role !== "corporate") {
      throw new ConvexError({ message: "Only corporate staff can switch communities", code: "FORBIDDEN" });
    }
    if (args.locationId && !(await ctx.db.get(args.locationId))) {
      throw new ConvexError({ message: "That community no longer exists", code: "NOT_FOUND" });
    }
    await ctx.db.patch(user._id, { homeLocationId: args.locationId });
    return null;
  },
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("users").collect();
  },
});

export const updateRole = mutation({
  args: {
    userId: v.id("users"),
    role: v.union(
      v.literal("corporate"),
      v.literal("admin"),
      v.literal("sales"),
      v.literal("nursing"),
      v.literal("billing"),
      v.literal("maintenance"),
      v.literal("front_desk"),
      v.literal("cna"),
      v.literal("med_tech"),
      v.literal("dining"),
      v.literal("housekeeper"),
      v.literal("driver"),
      v.literal("activities"),
      v.literal("clinical"),
      v.literal("marketing"),
      v.literal("scheduling"),
    ),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const caller = await ctx.db.query("users").withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier)).unique();
    if (!caller || (caller.role !== "admin" && caller.role !== "corporate")) throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
    // Corporate users have no single location, so clear any existing assignment
    const updates: { role: typeof args.role; locationId?: undefined } = { role: args.role };
    if (args.role === "corporate") {
      await ctx.db.patch(args.userId, { role: args.role, locationId: undefined });
      return;
    }
    await ctx.db.patch(args.userId, updates);
  },
});

export const updateStaffProfile = mutation({
  args: {
    userId: v.id("users"),
    phone: v.optional(v.string()),
    title: v.optional(v.string()),
    department: v.optional(v.string()),
    hireDate: v.optional(v.string()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const caller = await ctx.db.query("users").withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier)).unique();
    if (!caller || caller.role !== "admin") throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
    const { userId, ...updates } = args;
    await ctx.db.patch(userId, updates);
  },
});

export const setStaffActive = mutation({
  args: {
    userId: v.id("users"),
    isActive: v.boolean(),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const caller = await ctx.db.query("users").withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier)).unique();
    if (!caller || caller.role !== "admin") throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
    await ctx.db.patch(args.userId, { isActive: args.isActive });
  },
});

export const listAll = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    return ctx.db.query("users").collect();
  },
});

/** Staff can update their own emergency contact / certifications / bio */
export const updateSelfProfile = mutation({
  args: {
    emergencyContactName: v.optional(v.string()),
    emergencyContactPhone: v.optional(v.string()),
    emergencyContactRelationship: v.optional(v.string()),
    certifications: v.optional(v.string()),
    bio: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const user = await ctx.db.query("users").withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier)).unique();
    if (!user) throw new ConvexError({ message: "User not found", code: "NOT_FOUND" });
    await ctx.db.patch(user._id, args);
  },
});

/** Admin can also update the extended HR fields on any user */
export const updateStaffHR = mutation({
  args: {
    userId: v.id("users"),
    emergencyContactName: v.optional(v.string()),
    emergencyContactPhone: v.optional(v.string()),
    emergencyContactRelationship: v.optional(v.string()),
    certifications: v.optional(v.string()),
    bio: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const caller = await ctx.db.query("users").withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier)).unique();
    if (!caller || caller.role !== "admin") throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
    const { userId, ...updates } = args;
    await ctx.db.patch(userId, updates);
  },
});
