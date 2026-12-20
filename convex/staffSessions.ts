import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { AUDIT_ACTIONS, MAX_PIN_ATTEMPTS, hashPin, pinCheckResult } from "./securityLogic.ts";
import { HEARTBEAT_MS, MAX_SESSION_MS, deviceLabel, sessionState, type SessionState } from "./sessionLogic.ts";

const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};

const STATE_MESSAGES: Record<SessionState, string> = {
  active: "",
  needs_mfa: "Enter the code from your authenticator app first.",
  locked: "This screen is locked. Unlock it with your PIN.",
  expired: "You've been signed in for 12 hours. Please sign in again.",
  ended: "You've been signed out. Please sign in again.",
};

async function requireUser(ctx: QueryCtx | MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Please sign in");
  if (user.isActive === false) return fail("FORBIDDEN", "Your account is turned off");
  return user;
}

/** The caller's own session. Someone else's session id is treated as not found. */
async function ownSession(ctx: QueryCtx | MutationCtx, user: Doc<"users">, sessionId: Id<"staff_sessions">) {
  const session = await ctx.db.get("staff_sessions", sessionId);
  if (!session || session.userId !== user._id) return fail("NO_SESSION", "Session not found. Please sign in again.");
  return session;
}

/**
 * Server-side gate for resident data. With a session id it checks that exact browser session;
 * without one it requires the person to have at least one session that has passed MFA,
 * isn't locked or idle, and is under 12 hours old.
 */
export async function activeSessionFor(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
  sessionId?: Id<"staff_sessions">,
): Promise<Doc<"staff_sessions"> | null> {
  const now = Date.now();
  if (sessionId) {
    const s = await ctx.db.get("staff_sessions", sessionId);
    return s && s.userId === userId && sessionState(s, now) === "active" ? s : null;
  }
  const recent = await ctx.db
    .query("staff_sessions")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .order("desc")
    .take(20);
  return recent.find((s) => sessionState(s, now) === "active") ?? null;
}

/** Throwing form of `activeSessionFor`, for mutations and for queries that should error. */
export async function requireActiveSession(ctx: QueryCtx | MutationCtx, user: Doc<"users">, sessionId?: Id<"staff_sessions">) {
  const s = await activeSessionFor(ctx, user._id, sessionId);
  if (!s) return fail("SESSION_REQUIRED", "Unlock the screen (or sign in with your authenticator code) to see resident information.");
  return s;
}

/** Called once after sign-in on this browser. The session can't read resident data until MFA passes. */
export const start = mutation({
  args: { userAgent: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    // No role yet (new sign-ins, family accounts): no staff session, so no resident data
    if (!user.role) return fail("FORBIDDEN", "An administrator has not assigned your role yet.");
    const now = Date.now();
    const sessionId = await ctx.db.insert("staff_sessions", {
      userId: user._id,
      startedAt: now,
      lastActivityAt: now,
      device: deviceLabel(args.userAgent),
    });
    const mfa = await ctx.db.query("staff_mfa").withIndex("by_user", (q) => q.eq("userId", user._id)).unique();
    return { sessionId, mfaEnrolled: !!mfa?.confirmedAt };
  },
});

/** What the app shell should show: the app, the authenticator screen, the lock screen, or sign-in. */
export const status = query({
  args: { sessionId: v.id("staff_sessions") },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const session = await ctx.db.get("staff_sessions", args.sessionId);
    if (!session || session.userId !== user._id) return { state: "ended" as const, mfaEnrolled: false, hasPin: false, expiresAt: 0 };
    const mfa = await ctx.db.query("staff_mfa").withIndex("by_user", (q) => q.eq("userId", user._id)).unique();
    const pin = await ctx.db.query("staff_pins").withIndex("by_user", (q) => q.eq("userId", user._id)).unique();
    return {
      state: sessionState(session, Date.now()),
      mfaEnrolled: !!mfa?.confirmedAt,
      hasPin: !!pin && pinCheckResult(true, pin.failedAttempts).ok,
      expiresAt: session.startedAt + MAX_SESSION_MS,
      lastActivityAt: session.lastActivityAt,
    };
  },
});

/** Activity ping (throttled on the client). Only an active session is kept alive; a locked one stays locked. */
export const heartbeat = mutation({
  args: { sessionId: v.id("staff_sessions") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const session = await ownSession(ctx, user, args.sessionId);
    const now = Date.now();
    const state = sessionState(session, now);
    if (state === "active" && now - session.lastActivityAt >= HEARTBEAT_MS / 2) {
      await ctx.db.patch("staff_sessions", session._id, { lastActivityAt: now });
    }
    return { state };
  },
});

/** Lock now (lock button, or the browser's 10-minute idle timer). */
export const lock = mutation({
  args: { sessionId: v.id("staff_sessions") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const session = await ownSession(ctx, user, args.sessionId);
    if (session.lockedAt !== undefined || session.endedAt !== undefined) return null;
    await ctx.db.patch("staff_sessions", session._id, { lockedAt: Date.now() });
    await logAction(ctx, {
      action: AUDIT_ACTIONS.SESSION_LOCKED, resourceType: "session", resourceId: session._id,
      resourceLabel: user.name ?? user.email, description: `${user.name ?? "Staff"}'s screen locked`, device: session.device,
    });
    return null;
  },
});

/**
 * PIN quick-unlock, for the same person only: the caller must be the session's owner and the PIN
 * checked is their own. Five wrong PINs end the session. Never unlocks past the 12-hour limit.
 */
export const unlockWithPin = mutation({
  args: { sessionId: v.id("staff_sessions"), pin: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const session = await ownSession(ctx, user, args.sessionId);
    const state = sessionState(session, Date.now());
    if (state === "ended" || state === "expired" || state === "needs_mfa") return fail(state.toUpperCase(), STATE_MESSAGES[state]);
    const row = await ctx.db.query("staff_pins").withIndex("by_user", (q) => q.eq("userId", user._id)).unique();
    if (!row) return fail("NO_PIN", "You don't have an unlock PIN. Sign out and sign in again.");
    const matched = /^\d{4}$/.test(args.pin) && (await hashPin(args.pin, row.salt)) === row.pinHash;
    const result = pinCheckResult(matched, row.failedAttempts);
    const now = Date.now();
    if (result.ok) {
      if (row.failedAttempts > 0) await ctx.db.patch("staff_pins", row._id, { failedAttempts: 0 });
      await ctx.db.patch("staff_sessions", session._id, { lockedAt: undefined, lastActivityAt: now });
      return { ok: true as const };
    }
    await ctx.db.patch("staff_pins", row._id, { failedAttempts: row.failedAttempts + 1 });
    if (result.lockedOut) {
      await ctx.db.patch("staff_sessions", session._id, { endedAt: now, endReason: "pin_failures" });
      await logAction(ctx, {
        action: AUDIT_ACTIONS.SESSION_ENDED, resourceType: "session", resourceId: session._id, resourceLabel: user.name ?? user.email,
        description: `${user.name ?? "Staff"} was signed out after ${MAX_PIN_ATTEMPTS} wrong unlock PINs`, device: session.device, priority: "high",
      });
      return { ok: false as const, signedOut: true, attemptsLeft: 0 };
    }
    await ctx.db.patch("staff_sessions", session._id, { lockedAt: session.lockedAt ?? now });
    return { ok: false as const, signedOut: false, attemptsLeft: result.attemptsLeft };
  },
});

/** Ends this browser's session (sign-out, or the 12-hour limit reached). */
export const end = mutation({
  args: { sessionId: v.id("staff_sessions"), reason: v.optional(v.union(v.literal("sign_out"), v.literal("expired"))) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const session = await ctx.db.get("staff_sessions", args.sessionId);
    if (!session || session.userId !== user._id || session.endedAt !== undefined) return null;
    const reason = sessionState(session, Date.now()) === "expired" ? "expired" : (args.reason ?? "sign_out");
    await ctx.db.patch("staff_sessions", session._id, { endedAt: Date.now(), endReason: reason });
    if (reason === "expired") {
      await logAction(ctx, {
        action: AUDIT_ACTIONS.SESSION_ENDED, resourceType: "session", resourceId: session._id, resourceLabel: user.name ?? user.email,
        description: `${user.name ?? "Staff"} was signed out at the 12-hour limit`, device: session.device,
      });
    }
    return null;
  },
});
