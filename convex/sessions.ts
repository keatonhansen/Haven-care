import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { currentUser, fail, requireSession, touch, writeAudit } from "./lib/core";
import { MAX_PIN_FAILURES } from "./lib/config";
import { hashPin, randomHex, verifyPin } from "./lib/crypto";

/** Who am I (works before a staff session exists). */
export const me = query({
  args: {},
  handler: async (ctx) => {
    try {
      const u = await currentUser(ctx);
      return { _id: u._id, name: u.name, role: u.role ?? null, title: u.title ?? null };
    } catch {
      return null;
    }
  },
});

/** Called right after sign-in. Resident data stays unreachable until MFA passes. */
export const start = mutation({
  args: { clientInfo: v.optional(v.string()) },
  handler: async (ctx, { clientInfo }) => {
    const user = await currentUser(ctx);
    if (!user.role) fail("NO_ROLE", "Your account has not been set up by an admin yet. Enter your invite code.");
    const now = Date.now();
    const sessionId = await ctx.db.insert("staffSessions", {
      userId: user._id,
      startedAt: now,
      lastActivityAt: now,
      pinFailures: 0,
      clientInfo: clientInfo?.slice(0, 300),
    });
    const session = (await ctx.db.get(sessionId))!;
    await writeAudit(ctx, { user, action: "sign_in", session });
    const mfa = await ctx.db.query("mfa").withIndex("by_user", (q) => q.eq("userId", user._id)).unique();
    const pin = await ctx.db.query("pins").withIndex("by_user", (q) => q.eq("userId", user._id)).unique();
    return { sessionId, mfaEnrolled: !!mfa?.confirmedAt, hasPin: !!pin };
  },
});

export const status = query({
  args: { sessionId: v.id("staffSessions") },
  handler: async (ctx, { sessionId }) => {
    const { session, state, user } = await requireSession(ctx, sessionId, {
      allow: ["active", "locked", "ended", "expired", "needs_mfa"],
    });
    const mfa = await ctx.db.query("mfa").withIndex("by_user", (q) => q.eq("userId", user._id)).unique();
    const pin = await ctx.db.query("pins").withIndex("by_user", (q) => q.eq("userId", user._id)).unique();
    return {
      state,
      startedAt: session.startedAt,
      lastActivityAt: session.lastActivityAt,
      mfaEnrolled: !!mfa?.confirmedAt,
      hasPin: !!pin,
      user: { _id: user._id, name: user.name, role: user.role, title: user.title ?? null },
    };
  },
});

/** Client sends this on user activity (throttled). Resets the idle timer. */
export const heartbeat = mutation({
  args: { sessionId: v.id("staffSessions") },
  handler: async (ctx, { sessionId }) => {
    const { session } = await requireSession(ctx, sessionId);
    await touch(ctx, session);
  },
});

export const lock = mutation({
  args: { sessionId: v.id("staffSessions") },
  handler: async (ctx, { sessionId }) => {
    const { session, user } = await requireSession(ctx, sessionId, { allow: ["active", "locked"] });
    if (session.lockedAt === undefined) {
      await ctx.db.patch(session._id, { lockedAt: Date.now() });
      await writeAudit(ctx, { user, action: "session_locked", session });
    }
  },
});

/** PIN unlock: only the session's own signed-in user, with their own PIN. 5 misses end the session. */
export const unlockWithPin = mutation({
  args: { sessionId: v.id("staffSessions"), pin: v.string() },
  handler: async (ctx, { sessionId, pin }) => {
    const { session, user } = await requireSession(ctx, sessionId, { allow: ["active", "locked"] });
    const record = await ctx.db.query("pins").withIndex("by_user", (q) => q.eq("userId", user._id)).unique();
    if (!record) fail("NO_PIN", "No PIN set. Sign in again.");
    if (!(await verifyPin(pin, record.salt, record.hash))) {
      const failures = session.pinFailures + 1;
      if (failures >= MAX_PIN_FAILURES) {
        await ctx.db.patch(session._id, { pinFailures: failures, endedAt: Date.now(), endReason: "pin_failures" });
        await writeAudit(ctx, { user, action: "session_ended", session, detail: "5 wrong PINs", flagged: true });
        return { ok: false as const, signedOut: true, attemptsLeft: 0 };
      }
      await ctx.db.patch(session._id, { pinFailures: failures, lockedAt: session.lockedAt ?? Date.now() });
      return { ok: false as const, signedOut: false, attemptsLeft: MAX_PIN_FAILURES - failures };
    }
    await ctx.db.patch(session._id, { lockedAt: undefined, pinFailures: 0, lastActivityAt: Date.now() });
    return { ok: true as const, signedOut: false, attemptsLeft: MAX_PIN_FAILURES };
  },
});

export const setPin = mutation({
  args: { sessionId: v.id("staffSessions"), pin: v.string() },
  handler: async (ctx, { sessionId, pin }) => {
    const { session, user } = await requireSession(ctx, sessionId);
    if (!/^\d{4}$/.test(pin)) fail("BAD_PIN", "PIN must be exactly 4 digits.");
    if (/^(\d)\1{3}$/.test(pin) || ["1234", "4321", "0123"].includes(pin)) fail("WEAK_PIN", "Pick a PIN that isn't a repeat or a simple sequence.");
    const salt = randomHex(16);
    const hash = await hashPin(pin, salt);
    const existing = await ctx.db.query("pins").withIndex("by_user", (q) => q.eq("userId", user._id)).unique();
    if (existing) await ctx.db.patch(existing._id, { hash, salt, updatedAt: Date.now() });
    else await ctx.db.insert("pins", { userId: user._id, hash, salt, updatedAt: Date.now() });
    await touch(ctx, session);
  },
});

export const end = mutation({
  args: { sessionId: v.id("staffSessions") },
  handler: async (ctx, { sessionId }) => {
    const { session, user } = await requireSession(ctx, sessionId, { allow: ["active", "locked", "needs_mfa", "expired", "ended"] });
    if (session.endedAt === undefined) {
      await ctx.db.patch(session._id, { endedAt: Date.now(), endReason: "sign_out" });
      await writeAudit(ctx, { user, action: "sign_out", session });
    }
  },
});
