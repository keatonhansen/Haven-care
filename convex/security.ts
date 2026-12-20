import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { visitorIdFor } from "./pushIdentities.ts";
import { internal } from "./_generated/api";
import { activeBreakGlass, breakGlassRecipients, canOpenFullRecord, normallyCanOpen, seesFullRecord } from "./securityAccess.ts";
import { requireActiveSession } from "./staffSessions.ts";
import {
  AUDIT_ACTIONS, MAX_PIN_ATTEMPTS, PHI_FIELD_LABELS, grantExpiry, hashPin, normalizeSsn, pinCheckResult, pinProblem,
  primaryDiagnosis, reasonProblem, toHex, type PinCheck,
} from "./securityLogic.ts";

const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};

async function requireUser(ctx: MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Please sign in");
  if (user.isActive === false) return fail("FORBIDDEN", "Your account is turned off");
  return user;
}

const residentName = (lead: Doc<"leads">) => `${lead.firstName} ${lead.lastName}`.trim();

// ── Station lock PIN ────────────────────────────────────────────────────────

async function pinRow(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
  return ctx.db.query("staff_pins").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
}

/** Whether the signed-in person has a quick-unlock PIN, and whether it's been locked by wrong tries. */
export const pinStatus = query({
  args: {},
  handler: async (ctx): Promise<{ hasPin: boolean; lockedOut: boolean; updatedAt: string | null } | null> => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const row = await pinRow(ctx, user._id);
    if (!row) return { hasPin: false, lockedOut: false, updatedAt: null };
    return { hasPin: true, lockedOut: !pinCheckResult(true, row.failedAttempts).ok, updatedAt: row.updatedAt };
  },
});

/** Sets or replaces the person's own 4-digit PIN. Clears any lockout. */
export const setPin = mutation({
  // Needs an unlocked, MFA-verified session: otherwise anyone at a locked screen could set a new PIN and unlock with it
  args: { pin: v.string(), sessionId: v.optional(v.id("staff_sessions")) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    await requireActiveSession(ctx, user, args.sessionId);
    const problem = pinProblem(args.pin);
    if (problem) fail("BAD_REQUEST", problem);
    const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
    const fields = { pinHash: await hashPin(args.pin, salt), salt, failedAttempts: 0, updatedAt: new Date().toISOString() };
    const existing = await pinRow(ctx, user._id);
    if (existing) await ctx.db.patch("staff_pins", existing._id, fields);
    else await ctx.db.insert("staff_pins", { userId: user._id, ...fields });
    await logAction(ctx, {
      action: "security.pin_set", resourceType: "user", resourceId: user._id, resourceLabel: user.name ?? user.email,
      description: `${user.name ?? "Staff"} ${existing ? "changed" : "set"} their station unlock PIN`,
    });
    return null;
  },
});

export const removePin = mutation({
  args: { sessionId: v.optional(v.id("staff_sessions")) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    await requireActiveSession(ctx, user, args.sessionId);
    const existing = await pinRow(ctx, user._id);
    if (existing) await ctx.db.delete("staff_pins", existing._id);
    return null;
  },
});

/** One unlock try. Returns the result instead of throwing so a wrong try is still counted. */
export const verifyPin = mutation({
  args: { pin: v.string() },
  handler: async (ctx, args): Promise<PinCheck> => {
    const user = await requireUser(ctx);
    const row = await pinRow(ctx, user._id);
    if (!row) return { ok: false, attemptsLeft: 0, lockedOut: true };
    const matched = /^\d{4}$/.test(args.pin) && (await hashPin(args.pin, row.salt)) === row.pinHash;
    const result = pinCheckResult(matched, row.failedAttempts);
    if (result.ok) {
      if (row.failedAttempts > 0) await ctx.db.patch("staff_pins", row._id, { failedAttempts: 0 });
    } else {
      await ctx.db.patch("staff_pins", row._id, { failedAttempts: row.failedAttempts + 1 });
      // Log the moment it locks, not every try after
      if (result.lockedOut && row.failedAttempts + 1 === MAX_PIN_ATTEMPTS) {
        await logAction(ctx, {
          action: "security.pin_lockout", resourceType: "user", resourceId: user._id, resourceLabel: user.name ?? user.email,
          description: `Station PIN locked after too many wrong tries for ${user.name ?? "staff"}`,
        });
      }
    }
    return result;
  },
});

// ── Click-to-reveal sensitive fields ────────────────────────────────────────

const phiField = v.union(v.literal("ssn"), v.literal("dob"), v.literal("diagnosis"));

/** Whether a resident has an SSN on file (the number itself only comes from `revealField`). */
export const identifierStatus = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args): Promise<{ hasSsn: boolean; canEdit: boolean } | null> => {
    const user = await getCurrentUser(ctx);
    const lead = await ctx.db.get("leads", args.leadId);
    if (!user || !lead || !(await canOpenFullRecord(ctx, user, lead))) return null;
    const row = await ctx.db.query("resident_identifiers").withIndex("by_lead", (q) => q.eq("leadId", lead._id)).unique();
    return { hasSsn: !!row, canEdit: canEditIdentifiers(user) && normallyCanOpen(user, lead) };
  },
});

const canEditIdentifiers = (user: Doc<"users">) =>
  user.role === "admin" || user.role === "corporate" || user.role === "billing" || user.role === "nursing";

/** Returns one masked value and records who looked, at what, and when (PHI_VIEW). */
export const revealField = mutation({
  args: { leadId: v.id("leads"), field: phiField, sessionId: v.optional(v.id("staff_sessions")) },
  handler: async (ctx, args): Promise<string | null> => {
    const user = await requireUser(ctx);
    const lead = await ctx.db.get("leads", args.leadId);
    if (!lead) return fail("NOT_FOUND", "Resident not found");
    if (!(await canOpenFullRecord(ctx, user, lead))) return fail("FORBIDDEN", "You don't have access to this resident's record");
    const session = await requireActiveSession(ctx, user, args.sessionId);

    let value: string | null = null;
    if (args.field === "ssn") {
      const row = await ctx.db.query("resident_identifiers").withIndex("by_lead", (q) => q.eq("leadId", lead._id)).unique();
      value = row?.ssn ?? null;
    } else if (args.field === "dob") {
      value = lead.dateOfBirth ?? null;
    } else {
      value = lead.diagnoses?.trim() || null;
    }
    const at = new Date().toISOString();
    await logAction(ctx, {
      action: AUDIT_ACTIONS.PHI_VIEW, resourceType: "lead", resourceId: lead._id, resourceLabel: residentName(lead), leadId: lead._id,
      after: { field: args.field, viewedAt: at, viewedBy: user.name ?? user.email ?? "Staff", ...(args.field === "diagnosis" && { primary: !!primaryDiagnosis(value) }) },
      description: `${user.name ?? "Staff"} viewed ${PHI_FIELD_LABELS[args.field].toLowerCase()} for ${residentName(lead)}`,
      device: session.device,
    });
    return value;
  },
});

/** Saves or clears a resident's SSN. The number is never written to the audit log. */
export const setSsn = mutation({
  args: { leadId: v.id("leads"), ssn: v.union(v.string(), v.null()) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const lead = await ctx.db.get("leads", args.leadId);
    if (!lead) return fail("NOT_FOUND", "Resident not found");
    if (!normallyCanOpen(user, lead) || !canEditIdentifiers(user)) return fail("FORBIDDEN", "Only administrators, billing and nursing can change identifiers");
    const existing = await ctx.db.query("resident_identifiers").withIndex("by_lead", (q) => q.eq("leadId", lead._id)).unique();
    if (args.ssn === null) {
      if (existing) await ctx.db.delete("resident_identifiers", existing._id);
    } else {
      const ssn = normalizeSsn(args.ssn);
      if (!ssn) return fail("BAD_REQUEST", "Enter a valid 9-digit Social Security number");
      const fields = { ssn, updatedAt: new Date().toISOString(), updatedBy: user._id };
      if (existing) await ctx.db.patch("resident_identifiers", existing._id, fields);
      else await ctx.db.insert("resident_identifiers", { leadId: lead._id, ...fields });
    }
    await logAction(ctx, {
      action: "security.ssn_update", resourceType: "lead", resourceId: lead._id, resourceLabel: residentName(lead), leadId: lead._id,
      description: `${user.name ?? "Staff"} ${args.ssn === null ? "removed" : existing ? "updated" : "added"} the Social Security number for ${residentName(lead)}`,
    });
    return null;
  },
});

// ── Break-glass emergency access ────────────────────────────────────────────

export type RecordAccess = { status: "missing" } | { status: "full"; emergencyUntil: string | null } | { status: "restricted" };

/** Whether a record exists and how much of it this person can open. Never returns resident details. */
export const recordAccess = query({
  args: { id: v.string() },
  handler: async (ctx, args): Promise<RecordAccess> => {
    const user = await getCurrentUser(ctx);
    const leadId = ctx.db.normalizeId("leads", args.id);
    const lead = leadId ? await ctx.db.get("leads", leadId) : null;
    if (!user || !user.role || !lead) return { status: "missing" };
    if (normallyCanOpen(user, lead) && seesFullRecord(user)) return { status: "full", emergencyUntil: null };
    const grant = await activeBreakGlass(ctx, user._id, lead._id);
    return grant ? { status: "full", emergencyUntil: grant.expiresAt } : { status: "restricted" };
  },
});

/** Opens a record in an emergency. Requires a reason, logs a high-priority event and alerts the Executive Director. */
export const breakGlass = mutation({
  args: { leadId: v.string(), reason: v.string(), sessionId: v.optional(v.id("staff_sessions")) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user.role) return fail("FORBIDDEN", "Only staff can request emergency access");
    const leadId = ctx.db.normalizeId("leads", args.leadId);
    const lead = leadId ? await ctx.db.get("leads", leadId) : null;
    if (!lead) return fail("NOT_FOUND", "Resident not found");
    const problem = reasonProblem(args.reason);
    if (problem) return fail("BAD_REQUEST", problem);
    if (normallyCanOpen(user, lead) && seesFullRecord(user)) return fail("BAD_REQUEST", "You already have access to this record");
    if (await activeBreakGlass(ctx, user._id, lead._id)) return fail("CONFLICT", "You already have emergency access to this record");
    const session = await requireActiveSession(ctx, user, args.sessionId);

    const reason = args.reason.trim();
    const now = Date.now();
    const userName = user.name ?? user.email ?? "Staff";
    const expiresAt = grantExpiry(now);
    await ctx.db.insert("break_glass_grants", {
      userId: user._id, userName, leadId: lead._id, locationId: lead.locationId, reason,
      grantedAt: new Date(now).toISOString(), expiresAt,
    });
    await logAction(ctx, {
      action: AUDIT_ACTIONS.BREAK_GLASS, resourceType: "lead", resourceId: lead._id, resourceLabel: residentName(lead), leadId: lead._id,
      after: { priority: "high", reason, expiresAt },
      description: `EMERGENCY ACCESS: ${userName} opened ${residentName(lead)}'s record. Reason: ${reason}`,
      priority: "high",
      device: session.device,
    });
    await alertExecutiveDirector(ctx, lead, user, reason);
    return { expiresAt };
  },
});

/** Alerts the Executive Director(s) and acting administrator (corporate if there's nobody), in the app and by push. */
async function alertExecutiveDirector(ctx: MutationCtx, lead: Doc<"leads">, requester: Doc<"users">, reason: string) {
  const recipients = await breakGlassRecipients(ctx, lead, requester._id);
  const title = "Emergency record access (break-glass)";
  const body = `${requester.name ?? "A staff member"} opened ${residentName(lead)}'s record. Reason: ${reason.slice(0, 200)}`;
  for (const r of recipients) {
    await ctx.db.insert("notifications", { userId: r._id, type: "break_glass", title, body, leadId: lead._id, createdBy: requester._id });
  }
  const visitorIds = recipients.map(visitorIdFor).filter((id): id is string => id !== null);
  if (visitorIds.length > 0) {
    await ctx.scheduler.runAfter(0, internal.pushNotifications.sendNotification, { visitorIds, title, body, urgency: "high" });
  }
}
