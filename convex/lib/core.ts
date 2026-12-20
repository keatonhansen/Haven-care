import { ConvexError } from "convex/values";
import type { Infer } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { vAuditAction, vCapability, vRole } from "../schema";
import { IDLE_LOCK_MS, MAX_SESSION_MS, VIEW_LOG_DEBOUNCE_MS } from "./config";
import { authUserId } from "./identity";

export type Role = Infer<typeof vRole>;
export type Capability = Infer<typeof vCapability>;
export type AuditAction = Infer<typeof vAuditAction>;

export function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

// ---------- Roles and permissions (spec table) ----------
export const ROLE_DEFAULTS: Record<Role, Capability[]> = {
  corporate: ["resident.list", "resident.open", "resident.edit", "emar.use", "orders.manage", "audit.view", "mfa.reset", "staff.manage"],
  admin: ["resident.list", "resident.open", "resident.edit", "emar.use", "orders.manage", "audit.view", "mfa.reset", "staff.manage"],
  nurse: ["resident.list", "resident.open", "resident.edit", "emar.use", "orders.manage"],
  med_tech: ["resident.list", "resident.open", "emar.use"],
  caregiver: ["resident.list", "resident.open"],
  sales: ["resident.list"],
};

/** Role default, then the person's own override (an override always wins). */
export async function can(ctx: QueryCtx, user: Doc<"users">, cap: Capability): Promise<boolean> {
  if (!user.active || !user.role) return false;
  const override = await ctx.db
    .query("permissionOverrides")
    .withIndex("by_user", (q) => q.eq("userId", user._id))
    .filter((q) => q.eq(q.field("capability"), cap))
    .first();
  if (override) return override.granted;
  return ROLE_DEFAULTS[user.role].includes(cap);
}

export async function requireCap(ctx: QueryCtx, user: Doc<"users">, cap: Capability) {
  if (!(await can(ctx, user, cap))) fail("FORBIDDEN", "You don't have permission to do that.");
}

// ---------- Identity and sessions ----------
export async function currentUser(ctx: QueryCtx): Promise<Doc<"users">> {
  const id = await authUserId(ctx);
  if (!id) fail("UNAUTHENTICATED", "Sign in first.");
  const user = await ctx.db.get(id);
  if (!user) fail("UNAUTHENTICATED", "No account.");
  if (!user.active) fail("UNAUTHENTICATED", "This account is inactive.");
  return user;
}

export type SessionState = "active" | "locked" | "ended" | "expired" | "needs_mfa";

export function sessionState(s: Doc<"staffSessions">, now: number): SessionState {
  if (s.endedAt !== undefined) return "ended";
  if (now - s.startedAt >= MAX_SESSION_MS) return "expired";
  if (s.mfaVerifiedAt === undefined) return "needs_mfa";
  if (s.lockedAt !== undefined || now - s.lastActivityAt >= IDLE_LOCK_MS) return "locked";
  return "active";
}

const STATE_MESSAGES: Record<SessionState, string> = {
  active: "",
  locked: "Screen is locked. Enter your PIN.",
  ended: "Signed out. Sign in again.",
  expired: "12-hour limit reached. Sign in again.",
  needs_mfa: "Enter your authenticator code first.",
};

/**
 * Every function that touches resident data calls this first. Server-side check that the
 * caller owns the session, it is under 12 hours old, MFA passed, and it isn't idle-locked.
 */
export async function requireSession(
  ctx: QueryCtx,
  sessionId: Id<"staffSessions">,
  opts: { allow?: SessionState[] } = {},
) {
  const user = await currentUser(ctx);
  if (!user.role) fail("NO_ROLE", "Your account has not been set up by an admin yet.");
  const session = await ctx.db.get(sessionId);
  if (!session || session.userId !== user._id) fail("NO_SESSION", "Session not found.");
  const state = sessionState(session, Date.now());
  if (!(opts.allow ?? ["active"]).includes(state)) fail(state.toUpperCase(), STATE_MESSAGES[state]);
  return { user, session, state };
}

/** Mutations call this to reset the idle timer. */
export async function touch(ctx: MutationCtx, session: Doc<"staffSessions">) {
  await ctx.db.patch(session._id, { lastActivityAt: Date.now() });
}

// ---------- Audit (append-only) ----------
/**
 * The ONLY code that writes to the audit table, and it only inserts.
 * tests/appendOnly.test.ts fails the build if any file patches, replaces or deletes audit rows.
 */
export async function writeAudit(
  ctx: MutationCtx,
  e: {
    user: Doc<"users">;
    action: AuditAction;
    session?: Doc<"staffSessions">;
    resident?: Doc<"residents">;
    detail?: string;
    flagged?: boolean;
  },
) {
  return await ctx.db.insert("audit", {
    at: Date.now(),
    userId: e.user._id,
    userName: e.user.name,
    userRole: e.user.role,
    action: e.action,
    residentId: e.resident?._id,
    residentName: e.resident ? `${e.resident.lastName}, ${e.resident.firstName}` : undefined,
    detail: e.detail?.slice(0, 2000),
    flagged: e.flagged ?? false,
    sessionId: e.session?._id,
    clientInfo: e.session?.clientInfo,
    communityId: e.resident?.communityId ?? e.user.communityId,
  });
}

/** A view is logged at most once per minute per session and resident. */
export async function logView(ctx: MutationCtx, user: Doc<"users">, session: Doc<"staffSessions">, resident: Doc<"residents">, detail?: string) {
  const last = await ctx.db
    .query("audit")
    .withIndex("by_session_resident_action", (q) => q.eq("sessionId", session._id).eq("residentId", resident._id).eq("action", "view"))
    .order("desc")
    .first();
  if (last && Date.now() - last.at < VIEW_LOG_DEBOUNCE_MS && last.detail === detail) return;
  await writeAudit(ctx, { user, action: "view", session, resident, detail });
}

/** True if this session has a logged view of this resident (record queries refuse without one). */
export async function hasLoggedView(ctx: QueryCtx, sessionId: Id<"staffSessions">, residentId: Id<"residents">) {
  const row = await ctx.db
    .query("audit")
    .withIndex("by_session_resident_action", (q) => q.eq("sessionId", sessionId).eq("residentId", residentId).eq("action", "view"))
    .first();
  return row !== null;
}

// ---------- Resident access ----------
export function sameCommunity(user: Doc<"users">, resident: Doc<"residents">) {
  return user.role === "corporate" || (user.communityId !== undefined && user.communityId === resident.communityId);
}

export async function activeBreakGlass(ctx: QueryCtx, userId: Id<"users">, residentId: Id<"residents">, sessionId: Id<"staffSessions">) {
  const now = Date.now();
  const grants = await ctx.db
    .query("breakGlass")
    .withIndex("by_user_and_resident", (q) => q.eq("userId", userId).eq("residentId", residentId))
    .collect();
  return grants.find((g) => g.expiresAt > now && g.sessionId === sessionId) ?? null;
}

/** "normal" via role/override + same community, "break_glass" via an active grant, or null. */
export async function recordAccess(
  ctx: QueryCtx,
  user: Doc<"users">,
  resident: Doc<"residents">,
  sessionId: Id<"staffSessions">,
): Promise<"normal" | "break_glass" | null> {
  if (sameCommunity(user, resident) && (await can(ctx, user, "resident.open"))) return "normal";
  if (await activeBreakGlass(ctx, user._id, resident._id, sessionId)) return "break_glass";
  return null;
}

export async function requireRecordAccess(ctx: QueryCtx, user: Doc<"users">, resident: Doc<"residents">, sessionId: Id<"staffSessions">) {
  const access = await recordAccess(ctx, user, resident, sessionId);
  if (!access) fail("NEEDS_BREAK_GLASS", "You don't have access to this resident. Use break-glass with a reason if this is an emergency.");
  return access;
}

/** Staff who get break-glass alerts: anyone titled Executive Director + acting administrators; corporate if none. */
export async function breakGlassRecipients(ctx: QueryCtx, communityId: Id<"communities">) {
  const staff = await ctx.db.query("users").withIndex("by_community", (q) => q.eq("communityId", communityId)).collect();
  const eds = staff.filter((u) => u.active && (/executive\s+director/i.test(u.title ?? "") || u.actingAdministrator));
  if (eds.length) return eds;
  const all = await ctx.db.query("users").collect();
  return all.filter((u) => u.active && u.role === "corporate");
}

// ---------- Masking ----------
export function maskResident(r: Doc<"residents">) {
  const { ssn, dateOfBirth, diagnoses, ...rest } = r;
  return {
    ...rest,
    ssn: ssn ? "***-**-" + ssn.slice(-4).replace(/./g, "*") : null,
    dateOfBirth: "**/**/****",
    diagnoses: diagnoses.length ? `${diagnoses.length} hidden` : "None recorded",
    masked: true as const,
  };
}

// ---------- Time (community local) ----------
export function localParts(ms: number, timeZone: string) {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** UTC ms for a community-local "YYYY-MM-DD" + "HH:MM". */
export function localToUtc(date: string, time: string, timeZone: string) {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  let guess = Date.UTC(y, mo - 1, d, h, mi);
  for (let i = 0; i < 2; i++) {
    const p = localParts(guess, timeZone);
    const [py, pmo, pd] = p.date.split("-").map(Number);
    const [ph, pmi] = p.time.split(":").map(Number);
    const diff = Date.UTC(py, pmo - 1, pd, ph, pmi) - Date.UTC(y, mo - 1, d, h, mi);
    guess -= diff;
  }
  return guess;
}

export function addDays(date: string, n: number) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
