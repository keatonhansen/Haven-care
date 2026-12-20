import { stableToken } from "./authIdentity";
import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { logAction } from "./auditLog";
import { v } from "convex/values";
import { ConvexError } from "convex/values";

/**
 * One-time first-admin bootstrap. On a fresh deployment nobody has a role, so nobody can assign
 * one. Set HAVEN_BOOTSTRAP_ADMIN_EMAIL in the Convex dashboard (Settings > Environment Variables)
 * to the first administrator's email: when that person signs in, and only while no corporate or
 * admin account exists yet, they become corporate. Once any corporate/admin exists it does nothing,
 * so it can't be used to take over a running deployment. Remove the variable afterwards.
 */
export async function bootstrapRoleFor(
  ctx: MutationCtx,
  identity: { email?: string; emailVerified?: boolean },
): Promise<"corporate" | null> {
  const wanted = process.env.HAVEN_BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  const email = identity.email?.trim().toLowerCase();
  if (!wanted || !email || email !== wanted) return null;
  if (identity.emailVerified === false) return null; // the sign-in provider says this email isn't proven
  for await (const u of ctx.db.query("users")) {
    if (u.role === "corporate" || u.role === "admin") return null;
  }
  return "corporate";
}

export const updateCurrentUser = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const existing = await ctx.db
      .query("users")
      .withIndex("by_token", (q) =>
        q.eq("tokenIdentifier", stableToken(identity)),
      )
      .unique();

    const bootstrap = existing?.role ? null : await bootstrapRoleFor(ctx, identity);

    if (existing) {
      await ctx.db.patch(existing._id, {
        name: identity.name,
        email: identity.email,
        ...(bootstrap ? { role: bootstrap } : {}),
      });
      if (bootstrap) await logBootstrap(ctx, existing._id, identity.email);
      return existing._id;
    }

    const userId = await ctx.db.insert("users", {
      tokenIdentifier: stableToken(identity),
      name: identity.name,
      email: identity.email,
      // No role until an administrator assigns one: a new account sees no resident data (security
      // milestone). The one exception is the first-admin bootstrap above.
      ...(bootstrap ? { role: bootstrap } : {}),
    });
    if (bootstrap) await logBootstrap(ctx, userId, identity.email);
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
        q.eq("tokenIdentifier", stableToken(identity)),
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
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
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
    const caller = await ctx.db.query("users").withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity))).unique();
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
    const caller = await ctx.db.query("users").withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity))).unique();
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
    const caller = await ctx.db.query("users").withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity))).unique();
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
    const user = await ctx.db.query("users").withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity))).unique();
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
    const caller = await ctx.db.query("users").withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity))).unique();
    if (!caller || caller.role !== "admin") throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
    const { userId, ...updates } = args;
    await ctx.db.patch(userId, updates);
  },
});

async function logBootstrap(ctx: MutationCtx, userId: Id<"users">, email: string | undefined) {
  await logAction(ctx, {
    action: "role_bootstrap",
    resourceType: "user",
    resourceId: userId,
    resourceLabel: email,
    after: { role: "corporate" },
    description: `First administrator set from HAVEN_BOOTSTRAP_ADMIN_EMAIL (${email ?? "no email"})`,
    priority: "high",
  });
}
