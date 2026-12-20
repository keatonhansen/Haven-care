import { v } from "convex/values";
import { Secret, TOTP } from "otpauth";
import { mutation } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { fail, requireSession, writeAudit } from "./lib/core";
import { TOTP_ISSUER } from "./lib/config";

function totp(user: Doc<"users">, secret: string) {
  return new TOTP({ issuer: TOTP_ISSUER, label: user.name, secret: Secret.fromBase32(secret), digits: 6, period: 30, algorithm: "SHA1" });
}

/** One step (30 s) of clock drift allowed; a code (time step) can never be used twice. */
async function checkCode(ctx: MutationCtx, user: Doc<"users">, mfa: Doc<"mfa">, code: string) {
  if (!/^\d{6}$/.test(code)) return false;
  const now = Date.now();
  const delta = totp(user, mfa.secret).validate({ token: code, timestamp: now, window: 1 });
  if (delta === null) return false;
  const step = Math.floor(now / 30000) + delta;
  if (mfa.lastUsedStep !== undefined && step <= mfa.lastUsedStep) return false;
  await ctx.db.patch(mfa._id, { lastUsedStep: step });
  return true;
}

export const beginEnrollment = mutation({
  args: { sessionId: v.id("staffSessions") },
  handler: async (ctx, { sessionId }) => {
    const { user } = await requireSession(ctx, sessionId, { allow: ["needs_mfa"] });
    const existing = await ctx.db.query("mfa").withIndex("by_user", (q) => q.eq("userId", user._id)).unique();
    if (existing?.confirmedAt) fail("ALREADY_ENROLLED", "Authenticator already set up. Enter its code.");
    const secret = new Secret({ size: 20 }).base32;
    if (existing) await ctx.db.patch(existing._id, { secret, lastUsedStep: undefined });
    else await ctx.db.insert("mfa", { userId: user._id, secret });
    return { otpauthUri: totp(user, secret).toString(), secret };
  },
});

export const confirmEnrollment = mutation({
  args: { sessionId: v.id("staffSessions"), code: v.string() },
  handler: async (ctx, { sessionId, code }) => {
    const { user, session } = await requireSession(ctx, sessionId, { allow: ["needs_mfa"] });
    const mfa = await ctx.db.query("mfa").withIndex("by_user", (q) => q.eq("userId", user._id)).unique();
    if (!mfa || mfa.confirmedAt) fail("NO_ENROLLMENT", "Start authenticator setup first.");
    if (!(await checkCode(ctx, user, mfa, code))) fail("BAD_CODE", "That code didn't match. Check your phone's clock.");
    const now = Date.now();
    await ctx.db.patch(mfa._id, { confirmedAt: now });
    await ctx.db.patch(session._id, { mfaVerifiedAt: now, lastActivityAt: now });
    await writeAudit(ctx, { user, action: "mfa_enrolled", session });
  },
});

export const verify = mutation({
  args: { sessionId: v.id("staffSessions"), code: v.string() },
  handler: async (ctx, { sessionId, code }) => {
    const { user, session } = await requireSession(ctx, sessionId, { allow: ["needs_mfa"] });
    const mfa = await ctx.db.query("mfa").withIndex("by_user", (q) => q.eq("userId", user._id)).unique();
    if (!mfa?.confirmedAt) fail("NOT_ENROLLED", "Set up your authenticator first.");
    if (!(await checkCode(ctx, user, mfa, code))) fail("BAD_CODE", "That code didn't match.");
    const now = Date.now();
    await ctx.db.patch(session._id, { mfaVerifiedAt: now, lastActivityAt: now });
  },
});
// There is deliberately no function to turn MFA off. Resetting someone else's is in staff.ts.
