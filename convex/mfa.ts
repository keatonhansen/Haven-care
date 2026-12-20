import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { AUDIT_ACTIONS } from "./securityLogic.ts";
import { MAX_MFA_FAILURES, acceptedStep, newSecret, totpFor } from "./mfaLogic.ts";
import { sessionState } from "./sessionLogic.ts";
import { requireActiveSession } from "./staffSessions.ts";

// Every staff login needs an authenticator-app code. There is deliberately NO function that turns
// MFA off, for anyone. An admin can only reset ANOTHER person's authenticator (lost phone), which
// makes that person enroll again at their next sign-in. Nobody can reset their own.

const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};

async function requireUser(ctx: QueryCtx | MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Please sign in");
  if (user.isActive === false) return fail("FORBIDDEN", "Your account is turned off");
  return user;
}

const mfaRow = (ctx: QueryCtx | MutationCtx, userId: Id<"users">) =>
  ctx.db.query("staff_mfa").withIndex("by_user", (q) => q.eq("userId", userId)).unique();

/** A session waiting for its authenticator code, owned by the caller. */
async function pendingSession(ctx: MutationCtx, user: Doc<"users">, sessionId: Id<"staff_sessions">) {
  const session = await ctx.db.get("staff_sessions", sessionId);
  if (!session || session.userId !== user._id) return fail("NO_SESSION", "Session not found. Please sign in again.");
  const state = sessionState(session, Date.now());
  if (state === "ended" || state === "expired") return fail(state.toUpperCase(), "Please sign in again.");
  return session;
}

const label = (user: Doc<"users">) => user.email ?? user.name ?? "staff";

/** Count a wrong code; too many ends the session so codes can't be guessed. */
async function wrongCode(ctx: MutationCtx, user: Doc<"users">, session: Doc<"staff_sessions">) {
  const failures = (session.mfaFailures ?? 0) + 1;
  const ended = failures >= MAX_MFA_FAILURES;
  await ctx.db.patch("staff_sessions", session._id, ended ? { mfaFailures: failures, endedAt: Date.now(), endReason: "mfa_failures" } : { mfaFailures: failures });
  await logAction(ctx, {
    action: AUDIT_ACTIONS.MFA_FAILED, resourceType: "user", resourceId: user._id, resourceLabel: user.name ?? user.email,
    description: ended ? `${user.name ?? "Staff"} was signed out after ${MAX_MFA_FAILURES} wrong authenticator codes` : `Wrong authenticator code from ${user.name ?? "staff"}`,
    device: session.device, priority: ended ? "high" : undefined,
  });
  return { ok: false as const, signedOut: ended, attemptsLeft: MAX_MFA_FAILURES - failures };
}

export const status = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const row = await mfaRow(ctx, user._id);
    return { enrolled: !!row?.confirmedAt };
  },
});

/** First sign-in, or after an admin reset: make a secret and return the link the QR code encodes. */
export const beginEnrollment = mutation({
  args: { sessionId: v.id("staff_sessions") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    await pendingSession(ctx, user, args.sessionId);
    const existing = await mfaRow(ctx, user._id);
    if (existing?.confirmedAt) return fail("ALREADY_ENROLLED", "Your authenticator is already set up. Enter its code.");
    const secret = newSecret();
    if (existing) await ctx.db.patch("staff_mfa", existing._id, { secret, lastUsedStep: undefined });
    else await ctx.db.insert("staff_mfa", { userId: user._id, secret });
    return { otpauthUri: totpFor(label(user), secret).toString(), secret };
  },
});

/** Finish setup with the first code from the app. Also counts as this session's MFA. */
export const confirmEnrollment = mutation({
  args: { sessionId: v.id("staff_sessions"), code: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const session = await pendingSession(ctx, user, args.sessionId);
    const row = await mfaRow(ctx, user._id);
    if (!row || row.confirmedAt) return fail("NO_ENROLLMENT", "Start authenticator setup first.");
    const now = Date.now();
    const step = acceptedStep(row.secret, args.code.trim(), now, row.lastUsedStep);
    if (step === null) return await wrongCode(ctx, user, session);
    await ctx.db.patch("staff_mfa", row._id, { confirmedAt: now, lastUsedStep: step });
    await ctx.db.patch("staff_sessions", session._id, { mfaVerifiedAt: now, lastActivityAt: now, mfaFailures: 0 });
    await logAction(ctx, {
      action: AUDIT_ACTIONS.MFA_ENROLLED, resourceType: "user", resourceId: user._id, resourceLabel: user.name ?? user.email,
      description: `${user.name ?? "Staff"} set up their authenticator app`, device: session.device,
    });
    return { ok: true as const };
  },
});

/** The code at every sign-in. */
export const verify = mutation({
  args: { sessionId: v.id("staff_sessions"), code: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const session = await pendingSession(ctx, user, args.sessionId);
    const row = await mfaRow(ctx, user._id);
    if (!row?.confirmedAt) return fail("NOT_ENROLLED", "Set up your authenticator app first.");
    const now = Date.now();
    const step = acceptedStep(row.secret, args.code.trim(), now, row.lastUsedStep);
    if (step === null) return await wrongCode(ctx, user, session);
    await ctx.db.patch("staff_mfa", row._id, { lastUsedStep: step });
    await ctx.db.patch("staff_sessions", session._id, { mfaVerifiedAt: now, lastActivityAt: now, mfaFailures: 0 });
    return { ok: true as const };
  },
});

/** Who can reset whom: admins within their own community, corporate anyone. Never yourself. */
export function resetProblem(actor: Doc<"users">, target: Doc<"users">): string | null {
  if (actor._id === target._id) return "You can't reset your own authenticator. Ask another administrator.";
  if (actor.role === "corporate") return null;
  if (actor.role !== "admin") return "Only administrators can reset an authenticator.";
  if (target.role === "corporate") return "Only corporate can reset a corporate user's authenticator.";
  if (!actor.locationId || actor.locationId !== target.locationId) return "You can only reset staff at your own community.";
  return null;
}

/** Lost phone: remove someone else's authenticator and sign them out everywhere. */
export const resetForUser = mutation({
  args: { targetUserId: v.id("users"), sessionId: v.optional(v.id("staff_sessions")) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    await requireActiveSession(ctx, user, args.sessionId);
    const target = await ctx.db.get("users", args.targetUserId);
    if (!target) return fail("NOT_FOUND", "Staff member not found");
    const problem = resetProblem(user, target);
    if (problem) return fail("FORBIDDEN", problem);
    const row = await mfaRow(ctx, target._id);
    if (row) await ctx.db.delete("staff_mfa", row._id);
    const now = Date.now();
    const sessions = await ctx.db.query("staff_sessions").withIndex("by_user", (q) => q.eq("userId", target._id)).collect();
    for (const s of sessions) if (s.endedAt === undefined) await ctx.db.patch("staff_sessions", s._id, { endedAt: now, endReason: "mfa_reset" });
    await logAction(ctx, {
      action: AUDIT_ACTIONS.MFA_RESET, resourceType: "user", resourceId: target._id, resourceLabel: target.name ?? target.email,
      description: `${user.name ?? "An administrator"} reset ${target.name ?? "a staff member"}'s authenticator app`, priority: "high",
    });
    return null;
  },
});
