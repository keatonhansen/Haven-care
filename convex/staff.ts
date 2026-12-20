import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { vCapability, vRole } from "./schema";
import { can, currentUser, fail, requireCap, requireSession, ROLE_DEFAULTS, touch, writeAudit } from "./lib/core";
import { randomHex, sha256Hex } from "./lib/crypto";

export const list = query({
  args: { sessionId: v.id("staffSessions") },
  handler: async (ctx, { sessionId }) => {
    const { user } = await requireSession(ctx, sessionId);
    await requireCap(ctx, user, "staff.manage");
    const all = await ctx.db.query("users").collect();
    const visible = all.filter((u) => u.role && (user.role === "corporate" || u.communityId === user.communityId));
    return await Promise.all(
      visible.map(async (u) => {
        const overrides = await ctx.db.query("permissionOverrides").withIndex("by_user", (q) => q.eq("userId", u._id)).collect();
        const mfa = await ctx.db.query("mfa").withIndex("by_user", (q) => q.eq("userId", u._id)).unique();
        return {
          _id: u._id, name: u.name, role: u.role!, title: u.title ?? null, active: u.active,
          mfaEnrolled: !!mfa?.confirmedAt,
          roleDefaults: ROLE_DEFAULTS[u.role!],
          overrides: overrides.map((o) => ({ capability: o.capability, granted: o.granted })),
        };
      }),
    );
  },
});

/** My effective permissions, so the UI can hide what the server would refuse anyway. */
export const myCapabilities = query({
  args: { sessionId: v.id("staffSessions") },
  handler: async (ctx, { sessionId }) => {
    const { user } = await requireSession(ctx, sessionId, { allow: ["active", "locked"] });
    const caps = ["resident.list", "resident.open", "resident.edit", "emar.use", "orders.manage", "audit.view", "mfa.reset", "staff.manage"] as const;
    const out: string[] = [];
    for (const c of caps) if (await can(ctx, user, c)) out.push(c);
    return out;
  },
});

export const createInvite = mutation({
  args: { sessionId: v.id("staffSessions"), name: v.string(), role: vRole, title: v.optional(v.string()), communityId: v.optional(v.id("communities")) },
  handler: async (ctx, { sessionId, name, role, title, communityId }) => {
    const { user, session } = await requireSession(ctx, sessionId);
    await requireCap(ctx, user, "staff.manage");
    if (role === "corporate" && user.role !== "corporate") fail("FORBIDDEN", "Only corporate can invite corporate users.");
    if (!name.trim()) fail("INVALID", "Name is required.");
    const community = user.role === "corporate" ? communityId : user.communityId;
    if (role !== "corporate" && !community) fail("INVALID", "Pick a community for this person.");
    const code = randomHex(6).toUpperCase();
    await ctx.db.insert("staffInvites", {
      codeHash: await sha256Hex(code), name: name.trim(), role, title: title?.trim() || undefined,
      communityId: role === "corporate" ? undefined : community,
      createdBy: user._id, expiresAt: Date.now() + 7 * 24 * 3600 * 1000,
    });
    await writeAudit(ctx, { user, action: "staff_invite", session, detail: `${name} as ${role}` });
    await touch(ctx, session);
    return { code };
  },
});

/** A newly signed-up account redeems its one-time code to get its name, role and community. */
export const redeemInvite = mutation({
  args: { code: v.string() },
  handler: async (ctx, { code }) => {
    const user = await currentUser(ctx);
    if (user.role) fail("ALREADY_SET_UP", "This account is already set up.");
    const codeHash = await sha256Hex(code.trim().toUpperCase());
    const invite = await ctx.db.query("staffInvites").withIndex("by_code", (q) => q.eq("codeHash", codeHash)).unique();
    if (!invite || invite.usedBy || invite.expiresAt < Date.now()) fail("BAD_INVITE", "That invite code isn't valid.");
    await ctx.db.patch(invite._id, { usedBy: user._id });
    await ctx.db.patch(user._id, { name: invite.name, role: invite.role, title: invite.title, communityId: invite.communityId });
  },
});

export const setOverride = mutation({
  args: { sessionId: v.id("staffSessions"), userId: v.id("users"), capability: vCapability, granted: v.union(v.boolean(), v.null()) },
  handler: async (ctx, { sessionId, userId, capability, granted }) => {
    const { user, session } = await requireSession(ctx, sessionId);
    await requireCap(ctx, user, "staff.manage");
    if (userId === user._id) fail("FORBIDDEN", "You can't change your own permissions.");
    const target = await ctx.db.get(userId);
    if (!target?.role) fail("NOT_FOUND", "Staff member not found.");
    if (target.role === "corporate" && user.role !== "corporate") fail("FORBIDDEN", "Only corporate can change a corporate user's permissions.");
    if (user.role !== "corporate" && target.communityId !== user.communityId) fail("FORBIDDEN", "That person is in another community.");
    const existing = await ctx.db.query("permissionOverrides").withIndex("by_user", (q) => q.eq("userId", userId)).filter((q) => q.eq(q.field("capability"), capability)).first();
    if (existing) await ctx.db.delete(existing._id);
    if (granted !== null) await ctx.db.insert("permissionOverrides", { userId, capability, granted, setBy: user._id, setAt: Date.now() });
    await writeAudit(ctx, { user, action: "permission_change", session, detail: `${target.name}: ${capability} = ${granted === null ? "role default" : granted ? "granted" : "removed"}` });
  },
});

/** Reset ANOTHER person's authenticator (lost phone). Ends their sessions; they enroll again. */
export const resetMfa = mutation({
  args: { sessionId: v.id("staffSessions"), userId: v.id("users") },
  handler: async (ctx, { sessionId, userId }) => {
    const { user, session } = await requireSession(ctx, sessionId);
    await requireCap(ctx, user, "mfa.reset");
    if (userId === user._id) fail("FORBIDDEN", "You can't reset your own authenticator. Ask another admin.");
    const target = await ctx.db.get(userId);
    if (!target?.role) fail("NOT_FOUND", "Staff member not found.");
    if (target.role === "corporate" && user.role !== "corporate") fail("FORBIDDEN", "Only corporate can reset a corporate user's authenticator.");
    if (user.role !== "corporate" && target.communityId !== user.communityId) fail("FORBIDDEN", "That person is in another community.");
    const mfa = await ctx.db.query("mfa").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
    if (mfa) await ctx.db.delete(mfa._id);
    const sessions = await ctx.db.query("staffSessions").withIndex("by_user", (q) => q.eq("userId", userId)).collect();
    for (const s of sessions) if (s.endedAt === undefined) await ctx.db.patch(s._id, { endedAt: Date.now(), endReason: "mfa_reset" });
    await writeAudit(ctx, { user, action: "mfa_reset", session, detail: `Reset authenticator for ${target.name}`, flagged: true });
  },
});

export const myNotifications = query({
  args: { sessionId: v.id("staffSessions") },
  handler: async (ctx, { sessionId }) => {
    const { user } = await requireSession(ctx, sessionId);
    return await ctx.db.query("notifications").withIndex("by_user_and_at", (q) => q.eq("userId", user._id)).order("desc").take(50);
  },
});

export const markNotificationRead = mutation({
  args: { sessionId: v.id("staffSessions"), id: v.id("notifications") },
  handler: async (ctx, { sessionId, id }) => {
    const { user } = await requireSession(ctx, sessionId);
    const n = await ctx.db.get(id);
    if (!n || n.userId !== user._id) fail("NOT_FOUND", "Not found.");
    await ctx.db.patch(id, { readAt: Date.now() });
  },
});

export const communities = query({
  args: { sessionId: v.id("staffSessions") },
  handler: async (ctx, { sessionId }) => {
    const { user } = await requireSession(ctx, sessionId, { allow: ["active", "locked"] });
    const all = await ctx.db.query("communities").collect();
    return all.filter((c) => user.role === "corporate" || c._id === user.communityId).map((c) => ({ _id: c._id, name: c.name }));
  },
});
