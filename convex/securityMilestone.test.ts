// Tests for the security milestone: MFA, auto-lock + PIN unlock, 12-hour sign-out,
// access logging, the admin-only audit CSV, break-glass alerts and the append-only audit table.
// Role permissions and per-person overrides are untouched; these tests only cover the new rules.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { IDLE_LOCK_MS, MAX_SESSION_MS, deviceLabel, sessionState } from "./sessionLogic";
import { MAX_MFA_FAILURES, codeAt } from "./mfaLogic";
import { resetProblem } from "./mfa";
import { MAX_PIN_ATTEMPTS, hashPin } from "./securityLogic";
import { breakGlassRecipients } from "./securityAccess";

type Role = "corporate" | "admin" | "nursing" | "cna" | "maintenance" | "sales";
type T = ReturnType<typeof convexTest>;

const START = new Date("2026-12-17T10:00:00Z").getTime();
const MIN = 60 * 1000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});
afterEach(() => vi.useRealTimers());

/** Makes a staff member. `verified` gives them an active MFA-verified session, like after sign-in. */
async function staff(t: T, subject: string, role: Role, loc?: Id<"locations">, opts: { title?: string; verified?: boolean } = {}) {
  const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
  await identity.mutation(api.users.updateCurrentUser, {});
  const me = await identity.query(api.users.getCurrentUser, {});
  const userId = me!._id;
  await t.run((ctx) => ctx.db.patch(userId, { role, locationId: loc, ...(opts.title ? { title: opts.title } : {}) }));
  let sessionId: Id<"staff_sessions"> | undefined;
  if (opts.verified !== false) {
    sessionId = await t.run((ctx) =>
      ctx.db.insert("staff_sessions", { userId, startedAt: Date.now(), lastActivityAt: Date.now(), mfaVerifiedAt: Date.now() }),
    );
  }
  return { identity, userId, sessionId };
}

async function world(t: T) {
  const home = await t.run((ctx) => ctx.db.insert("locations", { name: "Abbington", slug: "abb", isActive: true }));
  const other = await t.run((ctx) => ctx.db.insert("locations", { name: "Other", slug: "oth", isActive: true }));
  const leadId = await t.run(async (ctx) => {
    const createdBy = await ctx.db.insert("users", { name: "Intake", tokenIdentifier: "intake-token", isActive: false });
    return ctx.db.insert("leads", { firstName: "Jane", lastName: "Doe", stage: "moved_in", locationId: home, createdBy, dateOfBirth: "1942-03-15", diagnoses: "CHF" });
  });
  return { home, other, leadId };
}

async function givePin(t: T, userId: Id<"users">, pin: string) {
  const salt = "test-salt";
  const pinHash = await hashPin(pin, salt);
  await t.run((ctx) => ctx.db.insert("staff_pins", { userId, pinHash, salt, failedAttempts: 0, updatedAt: new Date().toISOString() }));
}

const audit = (t: T, action: string) =>
  t.run(async (ctx) => (await ctx.db.query("audit_logs").collect()).filter((l) => l.action === action));

// ---------------------------------------------------------------- session rules (pure)

describe("session rules", () => {
  const base = { startedAt: START, lastActivityAt: START, mfaVerifiedAt: START };

  it("is active right after MFA, needs MFA before it", () => {
    expect(sessionState(base, START)).toBe("active");
    expect(sessionState({ startedAt: START, lastActivityAt: START }, START)).toBe("needs_mfa");
  });

  it("locks after 10 minutes idle, not before", () => {
    expect(sessionState(base, START + IDLE_LOCK_MS - 1)).toBe("active");
    expect(sessionState(base, START + IDLE_LOCK_MS)).toBe("locked");
    expect(IDLE_LOCK_MS).toBe(10 * MIN);
  });

  it("expires at 12 hours even with constant activity", () => {
    const busy = { ...base, lastActivityAt: START + MAX_SESSION_MS - MIN };
    expect(sessionState(busy, START + MAX_SESSION_MS - 1)).toBe("active");
    expect(sessionState(busy, START + MAX_SESSION_MS)).toBe("expired");
    expect(MAX_SESSION_MS).toBe(12 * 60 * MIN);
  });

  it("an ended session stays ended", () => {
    expect(sessionState({ ...base, endedAt: START }, START)).toBe("ended");
  });

  it("labels the device from the browser", () => {
    expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36")).toBe("Chrome on Windows");
    expect(deviceLabel(undefined)).toBeUndefined();
  });
});

// ---------------------------------------------------------------- MFA

describe("MFA for every staff login", () => {
  it("a new session can't read resident data until the authenticator code is entered", async () => {
    const t = convexTest(schema, modules);
    const { home, leadId } = await world(t);
    const nurse = await staff(t, "nurse", "nursing", home, { verified: false });

    const { sessionId, mfaEnrolled } = await nurse.identity.mutation(api.staffSessions.start, { userAgent: "Chrome on Mac" });
    expect(mfaEnrolled).toBe(false);
    expect(await nurse.identity.query(api.leads.get, { id: leadId, sessionId })).toBeNull();
    expect((await nurse.identity.query(api.staffSessions.status, { sessionId }))!.state).toBe("needs_mfa");

    const { secret, otpauthUri } = await nurse.identity.mutation(api.mfa.beginEnrollment, { sessionId });
    expect(otpauthUri).toMatch(/^otpauth:\/\/totp\/Haven/);
    expect((await nurse.identity.mutation(api.mfa.confirmEnrollment, { sessionId, code: codeAt(secret, Date.now()) })).ok).toBe(true);

    expect((await nurse.identity.query(api.leads.get, { id: leadId, sessionId }))!.firstName).toBe("Jane");
    expect(await audit(t, "MFA_ENROLLED")).toHaveLength(1);
  });

  it("asks for a code at every sign-in and refuses a reused code", async () => {
    const t = convexTest(schema, modules);
    const { home } = await world(t);
    const nurse = await staff(t, "nurse", "nursing", home, { verified: false });
    const first = await nurse.identity.mutation(api.staffSessions.start, {});
    const { secret } = await nurse.identity.mutation(api.mfa.beginEnrollment, { sessionId: first.sessionId });
    const code = codeAt(secret, Date.now());
    await nurse.identity.mutation(api.mfa.confirmEnrollment, { sessionId: first.sessionId, code });

    const second = await nurse.identity.mutation(api.staffSessions.start, {});
    expect(second.mfaEnrolled).toBe(true);
    expect((await nurse.identity.query(api.staffSessions.status, { sessionId: second.sessionId }))!.state).toBe("needs_mfa");
    // Same 30-second code again: replay refused
    expect((await nurse.identity.mutation(api.mfa.verify, { sessionId: second.sessionId, code })).ok).toBe(false);
    vi.setSystemTime(START + 60 * 1000);
    expect((await nurse.identity.mutation(api.mfa.verify, { sessionId: second.sessionId, code: codeAt(secret, Date.now()) })).ok).toBe(true);
  });

  it(`signs the session out after ${MAX_MFA_FAILURES} wrong codes and logs each one`, async () => {
    const t = convexTest(schema, modules);
    const { home } = await world(t);
    const nurse = await staff(t, "nurse", "nursing", home, { verified: false });
    const { sessionId } = await nurse.identity.mutation(api.staffSessions.start, {});
    await nurse.identity.mutation(api.mfa.beginEnrollment, { sessionId });
    let last;
    for (let i = 0; i < MAX_MFA_FAILURES; i++) last = await nurse.identity.mutation(api.mfa.confirmEnrollment, { sessionId, code: "000000" });
    expect(last).toMatchObject({ ok: false, signedOut: true });
    expect((await nurse.identity.query(api.staffSessions.status, { sessionId }))!.state).toBe("ended");
    expect(await audit(t, "MFA_FAILED")).toHaveLength(MAX_MFA_FAILURES);
  });

  it("has no way to turn MFA off: no disable function exists, for anyone", () => {
    const mfaFns = Object.keys(api.mfa as Record<string, unknown>);
    // anyApi accepts any property, so check the real module exports instead
    return import("./mfa").then((m) => {
      const exported = Object.keys(m);
      expect(exported.some((k) => /disable|turnoff|optout|remove/i.test(k))).toBe(false);
      expect(mfaFns).toBeDefined();
    });
  });

  it("an admin can't reset their own MFA (the only way to clear it)", async () => {
    const t = convexTest(schema, modules);
    const { home } = await world(t);
    const admin = await staff(t, "admin", "admin", home);
    await t.run((ctx) => ctx.db.insert("staff_mfa", { userId: admin.userId, secret: "X", confirmedAt: START }));

    await expect(admin.identity.mutation(api.mfa.resetForUser, { targetUserId: admin.userId })).rejects.toThrow(/own authenticator/);
    const still = await t.run((ctx) => ctx.db.query("staff_mfa").withIndex("by_user", (q) => q.eq("userId", admin.userId)).unique());
    expect(still?.confirmedAt).toBe(START);
  });

  it("an admin resets a lost phone only for their own community, never corporate; the person is signed out", async () => {
    const t = convexTest(schema, modules);
    const { home, other } = await world(t);
    const admin = await staff(t, "admin", "admin", home);
    const cna = await staff(t, "cna", "cna", home);
    const far = await staff(t, "far", "nursing", other);
    const corp = await staff(t, "corp", "corporate");
    const nurse = await staff(t, "nurse", "nursing", home);
    for (const u of [cna, far, corp]) await t.run((ctx) => ctx.db.insert("staff_mfa", { userId: u.userId, secret: "X", confirmedAt: START }));

    await expect(admin.identity.mutation(api.mfa.resetForUser, { targetUserId: far.userId })).rejects.toThrow(/own community/);
    await expect(admin.identity.mutation(api.mfa.resetForUser, { targetUserId: corp.userId })).rejects.toThrow(/corporate/);
    await expect(nurse.identity.mutation(api.mfa.resetForUser, { targetUserId: cna.userId })).rejects.toThrow(/Only administrators/);

    await admin.identity.mutation(api.mfa.resetForUser, { targetUserId: cna.userId });
    expect(await t.run((ctx) => ctx.db.query("staff_mfa").withIndex("by_user", (q) => q.eq("userId", cna.userId)).unique())).toBeNull();
    expect((await t.run((ctx) => ctx.db.get(cna.sessionId!)))!.endReason).toBe("mfa_reset");
    const [row] = await audit(t, "MFA_RESET");
    expect(row.priority).toBe("high");
  });

  it("corporate can reset anyone except themselves", async () => {
    const t = convexTest(schema, modules);
    const { home } = await world(t);
    const corp = await staff(t, "corp", "corporate");
    const corp2 = await staff(t, "corp2", "corporate");
    const admin = await staff(t, "admin", "admin", home);
    const [c, c2, a] = await t.run(async (ctx) => [await ctx.db.get(corp.userId), await ctx.db.get(corp2.userId), await ctx.db.get(admin.userId)]);
    expect(resetProblem(c!, c2!)).toBeNull();
    expect(resetProblem(c!, a!)).toBeNull();
    expect(resetProblem(c!, c!)).toMatch(/own/);
  });
});

// ---------------------------------------------------------------- auto-lock, PIN, 12 hours

describe("auto-lock and PIN unlock", () => {
  it("idle for 10 minutes: resident data stops loading until the PIN is entered", async () => {
    const t = convexTest(schema, modules);
    const { home, leadId } = await world(t);
    const nurse = await staff(t, "nurse", "nursing", home);
    await givePin(t, nurse.userId, "4829");
    const sessionId = nurse.sessionId!;

    vi.setSystemTime(START + 9 * MIN);
    expect(await nurse.identity.query(api.leads.get, { id: leadId, sessionId })).not.toBeNull();
    vi.setSystemTime(START + 10 * MIN);
    expect(await nurse.identity.query(api.leads.get, { id: leadId, sessionId })).toBeNull();
    expect((await nurse.identity.query(api.staffSessions.status, { sessionId }))!.state).toBe("locked");
    // Locked means locked: a heartbeat can't wake it
    expect((await nurse.identity.mutation(api.staffSessions.heartbeat, { sessionId })).state).toBe("locked");

    expect((await nurse.identity.mutation(api.staffSessions.unlockWithPin, { sessionId, pin: "4829" })).ok).toBe(true);
    expect(await nurse.identity.query(api.leads.get, { id: leadId, sessionId })).not.toBeNull();
  });

  it("the lock button locks right away and is logged", async () => {
    const t = convexTest(schema, modules);
    const { home } = await world(t);
    const nurse = await staff(t, "nurse", "nursing", home);
    await nurse.identity.mutation(api.staffSessions.lock, { sessionId: nurse.sessionId! });
    expect((await nurse.identity.query(api.staffSessions.status, { sessionId: nurse.sessionId! }))!.state).toBe("locked");
    expect(await audit(t, "SESSION_LOCKED")).toHaveLength(1);
  });

  it("PIN unlock works only for the same user: someone else can't unlock my screen, even with their own PIN", async () => {
    const t = convexTest(schema, modules);
    const { home } = await world(t);
    const nurse = await staff(t, "nurse", "nursing", home);
    const cna = await staff(t, "cna", "cna", home);
    await givePin(t, nurse.userId, "4829");
    await givePin(t, cna.userId, "7351");
    await nurse.identity.mutation(api.staffSessions.lock, { sessionId: nurse.sessionId! });

    await expect(cna.identity.mutation(api.staffSessions.unlockWithPin, { sessionId: nurse.sessionId!, pin: "7351" })).rejects.toThrow(/Session not found/);
    await expect(cna.identity.mutation(api.staffSessions.unlockWithPin, { sessionId: nurse.sessionId!, pin: "4829" })).rejects.toThrow(/Session not found/);
    expect((await nurse.identity.query(api.staffSessions.status, { sessionId: nurse.sessionId! }))!.state).toBe("locked");
    // And the nurse's own PIN is the only one that works for her
    expect((await nurse.identity.mutation(api.staffSessions.unlockWithPin, { sessionId: nurse.sessionId!, pin: "7351" })).ok).toBe(false);
  });

  it(`${MAX_PIN_ATTEMPTS} wrong PINs sign the person out completely`, async () => {
    const t = convexTest(schema, modules);
    const { home } = await world(t);
    const nurse = await staff(t, "nurse", "nursing", home);
    await givePin(t, nurse.userId, "4829");
    const sessionId = nurse.sessionId!;
    await nurse.identity.mutation(api.staffSessions.lock, { sessionId });
    let last;
    for (let i = 0; i < MAX_PIN_ATTEMPTS; i++) last = await nurse.identity.mutation(api.staffSessions.unlockWithPin, { sessionId, pin: "0000" });
    expect(last).toMatchObject({ ok: false, signedOut: true });
    await expect(nurse.identity.mutation(api.staffSessions.unlockWithPin, { sessionId, pin: "4829" })).rejects.toThrow(/signed out/);
    const [row] = await audit(t, "SESSION_ENDED");
    expect(row.priority).toBe("high");
  });

  it("forces sign-out at 12 hours: the PIN can't extend it and resident data stops", async () => {
    const t = convexTest(schema, modules);
    const { home, leadId } = await world(t);
    const nurse = await staff(t, "nurse", "nursing", home);
    await givePin(t, nurse.userId, "4829");
    const sessionId = nurse.sessionId!;

    // Busy all shift: heartbeat every 5 minutes for 12 hours
    for (let m = 5; m < 12 * 60; m += 5) {
      vi.setSystemTime(START + m * MIN);
      await nurse.identity.mutation(api.staffSessions.heartbeat, { sessionId });
    }
    expect(await nurse.identity.query(api.leads.get, { id: leadId, sessionId })).not.toBeNull();

    vi.setSystemTime(START + 12 * 60 * MIN);
    expect((await nurse.identity.query(api.staffSessions.status, { sessionId }))!.state).toBe("expired");
    expect(await nurse.identity.query(api.leads.get, { id: leadId, sessionId })).toBeNull();
    await expect(nurse.identity.mutation(api.staffSessions.unlockWithPin, { sessionId, pin: "4829" })).rejects.toThrow(/12 hours/);

    await nurse.identity.mutation(api.staffSessions.end, { sessionId });
    expect((await t.run((ctx) => ctx.db.get(sessionId)))!.endReason).toBe("expired");
    expect(await audit(t, "SESSION_ENDED")).toHaveLength(1);
  });

  it("signing out ends the session for good", async () => {
    const t = convexTest(schema, modules);
    const { home, leadId } = await world(t);
    const nurse = await staff(t, "nurse", "nursing", home);
    await nurse.identity.mutation(api.staffSessions.end, { sessionId: nurse.sessionId!, reason: "sign_out" });
    expect(await nurse.identity.query(api.leads.get, { id: leadId, sessionId: nurse.sessionId! })).toBeNull();
  });
  it("a locked screen can't set a new PIN to unlock itself", async () => {
    const t = convexTest(schema, modules);
    const { home } = await world(t);
    const nurse = await staff(t, "nurse", "nursing", home);
    await nurse.identity.mutation(api.security.setPin, { pin: "4821", sessionId: nurse.sessionId });
    await nurse.identity.mutation(api.staffSessions.lock, { sessionId: nurse.sessionId! });
    await expect(nurse.identity.mutation(api.security.setPin, { pin: "1111", sessionId: nurse.sessionId })).rejects.toThrow(/Unlock/);
    await expect(nurse.identity.mutation(api.security.removePin, { sessionId: nurse.sessionId })).rejects.toThrow(/Unlock/);
    const res = await nurse.identity.mutation(api.staffSessions.unlockWithPin, { sessionId: nurse.sessionId!, pin: "1111" });
    expect(res.ok).toBe(false);
  });
});

describe("logging views, prints and exports", () => {
  it("records who, which resident, when and from which device", async () => {
    const t = convexTest(schema, modules);
    const { home, leadId } = await world(t);
    const nurse = await staff(t, "nurse", "nursing", home);
    await t.run((ctx) => ctx.db.patch(nurse.sessionId!, { device: "Chrome on Windows" }));

    await nurse.identity.mutation(api.auditLog.logRecordAccess, { kind: "view", leadId, what: "Resident record", sessionId: nurse.sessionId });
    await nurse.identity.mutation(api.auditLog.logRecordAccess, { kind: "print", leadId, what: "Service plan", sessionId: nurse.sessionId });
    await nurse.identity.mutation(api.auditLog.logRecordAccess, { kind: "export", what: "ECP (CSV)", residentCount: 14, sessionId: nurse.sessionId });

    const [view] = await audit(t, "RECORD_VIEW");
    expect(view).toMatchObject({ userId: nurse.userId, leadId, device: "Chrome on Windows", resourceLabel: "Jane Doe" });
    expect(Math.floor(view._creationTime)).toBe(START);
    expect((await audit(t, "RECORD_PRINT"))[0].description).toMatch(/printed Service plan for Jane Doe/);
    expect((await audit(t, "RECORD_EXPORT"))[0].description).toMatch(/exported ECP \(CSV\) for 14 residents/);
  });

  it("won't log (or allow) access to a resident the user can't open, or from a locked screen", async () => {
    const t = convexTest(schema, modules);
    const { other, leadId } = await world(t);
    const far = await staff(t, "far", "nursing", other);
    await expect(far.identity.mutation(api.auditLog.logRecordAccess, { kind: "view", leadId, what: "Resident record" })).rejects.toThrow(/can't open/);

    vi.setSystemTime(START + IDLE_LOCK_MS);
    await expect(far.identity.mutation(api.auditLog.logRecordAccess, { kind: "export", what: "x" })).rejects.toThrow(/Unlock/);
  });

  it("resident reads never send DOB or diagnoses to the browser; only masked hints", async () => {
    const t = convexTest(schema, modules);
    const { home, leadId } = await world(t);
    const nurse = await staff(t, "nurse", "nursing", home);
    const lead = await nurse.identity.query(api.leads.get, { id: leadId, sessionId: nurse.sessionId });
    expect(lead).not.toBeNull();
    expect(lead!.dateOfBirth).toBeUndefined();
    expect(lead!.diagnoses).toBeUndefined();
    expect(JSON.stringify(lead)).not.toMatch(/1942-03-15|CHF/);
    expect((lead as { phi?: unknown }).phi).toMatchObject({ hasDiagnoses: true, hasPrimaryDiagnosis: true });
    expect((lead as { phi: { dobMasked: string } }).phi.dobMasked).not.toContain("1942-03-15");
  });

  it("a resident's access history is hidden from people who can't open the record", async () => {
    const t = convexTest(schema, modules);
    const { home, other, leadId } = await world(t);
    const nurse = await staff(t, "nurse", "nursing", home);
    const far = await staff(t, "far", "nursing", other);
    await nurse.identity.mutation(api.auditLog.logRecordAccess, { kind: "view", leadId, what: "Resident record" });
    expect((await nurse.identity.query(api.auditLog.listForLead, { leadId })).length).toBeGreaterThan(0);
    expect(await far.identity.query(api.auditLog.listForLead, { leadId })).toEqual([]);
  });

  it("revealing SSN, DOB or diagnoses needs an active session and is logged with the device", async () => {
    const t = convexTest(schema, modules);
    const { home, leadId } = await world(t);
    const nurse = await staff(t, "nurse", "nursing", home);
    await t.run((ctx) => ctx.db.patch(nurse.sessionId!, { device: "Safari on iPad" }));
    expect(await nurse.identity.mutation(api.security.revealField, { leadId, field: "dob" })).toBe("1942-03-15");
    expect(await nurse.identity.mutation(api.security.revealField, { leadId, field: "diagnosis" })).toBe("CHF");
    const reveals = await audit(t, "PHI_VIEW");
    expect(reveals).toHaveLength(2);
    expect(reveals.every((r) => r.device === "Safari on iPad")).toBe(true);

    vi.setSystemTime(START + IDLE_LOCK_MS);
    await expect(nurse.identity.mutation(api.security.revealField, { leadId, field: "dob" })).rejects.toThrow(/Unlock/);
  });
});

// ---------------------------------------------------------------- audit viewer + CSV

describe("audit log viewer", () => {
  it("a non-admin can't export the audit CSV (or read the log)", async () => {
    const t = convexTest(schema, modules);
    const { home } = await world(t);
    for (const role of ["nursing", "cna", "sales", "maintenance"] as const) {
      const u = await staff(t, `u-${role}`, role, home);
      await expect(u.identity.mutation(api.auditLog.exportRows, {})).rejects.toThrow(/Admin access required/);
      await expect(u.identity.query(api.auditLog.list, { paginationOpts: { numItems: 10, cursor: null } })).rejects.toThrow(/Admin access required/);
    }
    expect(await audit(t, "AUDIT_EXPORT")).toHaveLength(0);
  });

  it("an admin exports, and the export itself is logged; but not from a locked screen", async () => {
    const t = convexTest(schema, modules);
    const { home } = await world(t);
    const admin = await staff(t, "admin", "admin", home);
    await admin.identity.mutation(api.auditLog.exportRows, {});
    expect(await audit(t, "AUDIT_EXPORT")).toHaveLength(1);

    vi.setSystemTime(START + IDLE_LOCK_MS);
    await expect(admin.identity.mutation(api.auditLog.exportRows, {})).rejects.toThrow(/Unlock/);
  });

  it("filters by the new access actions", async () => {
    const t = convexTest(schema, modules);
    const { home, leadId } = await world(t);
    const admin = await staff(t, "admin", "admin", home);
    await admin.identity.mutation(api.auditLog.logRecordAccess, { kind: "print", leadId, what: "Face sheet" });
    const page = await admin.identity.query(api.auditLog.list, { paginationOpts: { numItems: 10, cursor: null }, action: "RECORD_PRINT" });
    expect(page.page).toHaveLength(1);
  });
});

// ---------------------------------------------------------------- break-glass recipients

describe("break-glass alerts", () => {
  it("go to everyone titled Executive Director plus today's acting administrator, never the requester", async () => {
    const t = convexTest(schema, modules);
    const { home, leadId } = await world(t);
    const ed = await staff(t, "ed", "admin", home, { title: "Executive Director" });
    const acting = await staff(t, "acting", "nursing", home, { title: "Director of Nursing" });
    const bystander = await staff(t, "admin2", "admin", home, { title: "Business Office Manager" });
    const requester = await staff(t, "req", "nursing", home, { title: "Executive Director" });
    await t.run((ctx) =>
      ctx.db.insert("acting_administrators", {
        locationId: home, actingUserId: acting.userId, actingName: "acting", absentName: "ed",
        startDate: "2026-12-16", endDate: "2026-12-18", designatedById: ed.userId, designatedByName: "ed", designatedAt: new Date().toISOString(),
      }),
    );
    const ids = await t.run(async (ctx) => {
      const lead = (await ctx.db.get(leadId))!;
      return (await breakGlassRecipients(ctx, lead, requester.userId, "2026-12-17")).map((u) => u._id).sort();
    });
    expect(ids).toEqual([ed.userId, acting.userId].sort());
    expect(ids).not.toContain(bystander.userId);
  });

  it("an expired or revoked acting administrator isn't alerted; corporate is the fallback", async () => {
    const t = convexTest(schema, modules);
    const { home, leadId } = await world(t);
    const corp = await staff(t, "corp", "corporate");
    const old = await staff(t, "old", "nursing", home);
    const requester = await staff(t, "req", "nursing", home);
    await t.run(async (ctx) => {
      const base = { locationId: home, actingUserId: old.userId, actingName: "old", absentName: "ed", designatedById: corp.userId, designatedByName: "corp", designatedAt: "" };
      await ctx.db.insert("acting_administrators", { ...base, startDate: "2026-12-01", endDate: "2026-12-10" });
      await ctx.db.insert("acting_administrators", { ...base, startDate: "2026-12-15", endDate: "2026-12-20", revokedAt: "2026-12-16" });
    });
    const ids = await t.run(async (ctx) => (await breakGlassRecipients(ctx, (await ctx.db.get(leadId))!, requester.userId, "2026-12-17")).map((u) => u._id));
    expect(ids).toEqual([corp.userId]);
  });

  it("the break-glass audit row is flagged high priority and needs an active session", async () => {
    const t = convexTest(schema, modules);
    const { home, other, leadId } = await world(t);
    await staff(t, "ed", "admin", home, { title: "Executive Director" });
    const far = await staff(t, "far", "nursing", other);
    await far.identity.mutation(api.security.breakGlass, { leadId, reason: "Fall in hallway, covering for night nurse" });
    const [row] = await audit(t, "BREAK_GLASS");
    expect(row.priority).toBe("high");

    const far2 = await staff(t, "far2", "nursing", other, { verified: false });
    await expect(far2.identity.mutation(api.security.breakGlass, { leadId, reason: "Fall in hallway, covering for night nurse" })).rejects.toThrow(/Unlock|sign in/);
  });
});

// ---------------------------------------------------------------- append-only

describe("audit table is append-only", () => {
  // Every backend source file, read as text (tests excluded, generated code excluded)
  const sources = import.meta.glob(["./**/*.ts", "!./**/*.test.ts", "!./_generated/**"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;

  it("scans the backend", () => {
    expect(Object.keys(sources).length).toBeGreaterThan(50);
  });

  it("no code patches, replaces or deletes an audit_logs row by table name", () => {
    const offenders = Object.entries(sources).filter(([, src]) => /db\.(patch|replace|delete)\(\s*["']audit_logs["']/.test(src));
    expect(offenders.map(([f]) => f)).toEqual([]);
  });

  it("files that can see audit_logs ids have no patch, replace or delete calls at all", () => {
    const readers = Object.entries(sources).filter(([, src]) => /["']audit_logs["']/.test(src));
    expect(readers.length).toBeGreaterThan(0);
    const offenders = readers.filter(([, src]) => /db\.(patch|replace|delete)\(/.test(src)).map(([f]) => f);
    expect(offenders).toEqual([]);
  });

  it("no function accepts an audit_logs id from a caller", () => {
    const offenders = Object.entries(sources).filter(([, src]) => /v\.id\(\s*["']audit_logs["']\s*\)/.test(src)).map(([f]) => f);
    expect(offenders).toEqual([]);
  });
});
