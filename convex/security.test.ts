import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { MAX_PIN_ATTEMPTS } from "./securityLogic";

type Role = "corporate" | "admin" | "nursing" | "cna" | "maintenance" | "sales";

async function setup(t: ReturnType<typeof convexTest>) {
  const home = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const other = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, role: Role, loc?: Id<"locations">, title?: string) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    // Every test user starts with an active, MFA-verified session (the security gate needs one)
    const sessionId = await t.run(async (ctx) => {
      await ctx.db.patch(me!._id, { role, locationId: loc, ...(title ? { title } : {}) });
      const now = Date.now();
      return ctx.db.insert("staff_sessions", { userId: me!._id, startedAt: now, lastActivityAt: now, mfaVerifiedAt: now });
    });
    return { identity, userId: me!._id, sessionId };
  };
  const ed = await make("ed", "admin", home, "Executive Director");
  const nurse = await make("nurse", "nursing", home);
  const cna = await make("cna", "cna", home);
  const fixer = await make("fixer", "maintenance", home);
  const outsider = await make("outsider", "nursing", other);
  const leadId = await t.run((ctx) =>
    ctx.db.insert("leads", {
      firstName: "Jane", lastName: "Doe", stage: "moved_in", locationId: home, createdBy: ed.userId,
      dateOfBirth: "1942-03-15", diagnoses: "Dementia, CHF",
    }),
  );
  return { home, other, ed, nurse, cna, fixer, outsider, leadId };
}

const auditOf = (t: ReturnType<typeof convexTest>, action: string) =>
  t.run(async (ctx) => (await ctx.db.query("audit_logs").collect()).filter((l) => l.action === action));

beforeEach(() => {
  // Break-glass schedules an urgent push; fake timers keep it from running mid-test
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-17T10:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

describe("station PIN", () => {
  it("sets, verifies and locks after too many wrong tries", async () => {
    const t = convexTest(schema, modules);
    const { cna } = await setup(t);

    expect(await cna.identity.query(api.security.pinStatus, {})).toEqual({ hasPin: false, lockedOut: false, updatedAt: null });
    await expect(cna.identity.mutation(api.security.setPin, { pin: "1234" })).rejects.toThrow(/harder/);
    await cna.identity.mutation(api.security.setPin, { pin: "4829" });
    expect((await cna.identity.query(api.security.pinStatus, {}))!.hasPin).toBe(true);

    // The PIN itself is never stored
    const row = await t.run(async (ctx) => (await ctx.db.query("staff_pins").collect())[0]);
    expect(row.pinHash).not.toContain("4829");

    expect(await cna.identity.mutation(api.security.verifyPin, { pin: "4829" })).toEqual({ ok: true });
    for (let i = 1; i < MAX_PIN_ATTEMPTS; i++) {
      expect(await cna.identity.mutation(api.security.verifyPin, { pin: "0001" })).toMatchObject({ ok: false, lockedOut: false });
    }
    expect(await cna.identity.mutation(api.security.verifyPin, { pin: "0001" })).toMatchObject({ ok: false, lockedOut: true });
    // Right PIN no longer works once locked
    expect(await cna.identity.mutation(api.security.verifyPin, { pin: "4829" })).toMatchObject({ ok: false, lockedOut: true });
    expect((await cna.identity.query(api.security.pinStatus, {}))!.lockedOut).toBe(true);
    expect(await auditOf(t, "security.pin_lockout")).toHaveLength(1);

    // Setting a new PIN after signing in again clears the lock
    await cna.identity.mutation(api.security.setPin, { pin: "5830" });
    expect(await cna.identity.mutation(api.security.verifyPin, { pin: "5830" })).toEqual({ ok: true });
  });
});

describe("click-to-reveal", () => {
  it("returns the value and logs a PHI_VIEW with who, what and when", async () => {
    const t = convexTest(schema, modules);
    const { nurse, leadId } = await setup(t);

    expect(await nurse.identity.mutation(api.security.revealField, { leadId, field: "dob" })).toBe("1942-03-15");
    expect(await nurse.identity.mutation(api.security.revealField, { leadId, field: "diagnosis" })).toBe("Dementia, CHF");

    const views = await auditOf(t, "PHI_VIEW");
    expect(views).toHaveLength(2);
    expect(views[0]).toMatchObject({ userId: nurse.userId, leadId, resourceType: "lead" });
    expect(JSON.parse(views[0].after!)).toMatchObject({ field: "dob", viewedAt: "2026-12-17T10:00:00.000Z" });
  });

  it("refuses people outside the record and maintenance staff", async () => {
    const t = convexTest(schema, modules);
    const { outsider, fixer, leadId } = await setup(t);
    await expect(outsider.identity.mutation(api.security.revealField, { leadId, field: "dob" })).rejects.toThrow(/access/);
    await expect(fixer.identity.mutation(api.security.revealField, { leadId, field: "diagnosis" })).rejects.toThrow(/access/);
    expect(await auditOf(t, "PHI_VIEW")).toHaveLength(0);
  });

  it("keeps the SSN out of the record and lets only authorized roles set it", async () => {
    const t = convexTest(schema, modules);
    const { nurse, cna, leadId } = await setup(t);

    await expect(cna.identity.mutation(api.security.setSsn, { leadId, ssn: "123-45-6789" })).rejects.toThrow();
    await expect(nurse.identity.mutation(api.security.setSsn, { leadId, ssn: "000-00-0000" })).rejects.toThrow(/valid/);
    await nurse.identity.mutation(api.security.setSsn, { leadId, ssn: "123456789" });

    expect(await cna.identity.query(api.security.identifierStatus, { leadId })).toEqual({ hasSsn: true, canEdit: false });
    const lead = await nurse.identity.query(api.leads.get, { id: leadId });
    expect(JSON.stringify(lead)).not.toContain("6789");
    expect(await cna.identity.mutation(api.security.revealField, { leadId, field: "ssn" })).toBe("123-45-6789");
  });
});

describe("break-glass", () => {
  const REASON = "Resident fell in the lobby, need code status";

  it("needs a reason, opens the record for an hour, logs it and alerts the Executive Director", async () => {
    const t = convexTest(schema, modules);
    const { outsider, ed, leadId } = await setup(t);

    expect(await outsider.identity.query(api.leads.get, { id: leadId })).toBeNull();
    expect(await outsider.identity.query(api.security.recordAccess, { id: leadId })).toEqual({ status: "restricted" });
    await expect(outsider.identity.mutation(api.security.breakGlass, { leadId, reason: "help" })).rejects.toThrow(/at least/);

    const { expiresAt } = await outsider.identity.mutation(api.security.breakGlass, { leadId, reason: REASON });
    expect(expiresAt).toBe("2026-12-17T11:00:00.000Z");
    expect((await outsider.identity.query(api.leads.get, { id: leadId }))?._id).toBe(leadId);
    expect(await outsider.identity.query(api.security.recordAccess, { id: leadId })).toEqual({ status: "full", emergencyUntil: expiresAt });

    const [event] = await auditOf(t, "BREAK_GLASS");
    expect(event).toMatchObject({ userId: outsider.userId, leadId });
    expect(JSON.parse(event.after!)).toMatchObject({ priority: "high", reason: REASON });

    const alerts = await t.run((ctx) => ctx.db.query("notifications").withIndex("by_user", (q) => q.eq("userId", ed.userId)).collect());
    expect(alerts.map((a) => a.type)).toContain("break_glass");

    // No stacking a second grant while one is active
    await expect(outsider.identity.mutation(api.security.breakGlass, { leadId, reason: REASON })).rejects.toThrow(/already/);

    // An hour later the record closes again
    vi.setSystemTime(new Date("2026-12-17T11:00:01Z"));
    expect(await outsider.identity.query(api.leads.get, { id: leadId })).toBeNull();
  });

  it("isn't needed by people who already have access", async () => {
    const t = convexTest(schema, modules);
    const { nurse, leadId } = await setup(t);
    await expect(nurse.identity.mutation(api.security.breakGlass, { leadId, reason: REASON })).rejects.toThrow(/already have access/);
  });
});

describe("audit log filters and export", () => {
  it("filters by action and resident, and only admins export (which is itself audited)", async () => {
    const t = convexTest(schema, modules);
    const { ed, nurse, leadId } = await setup(t);
    await nurse.identity.mutation(api.security.revealField, { leadId, field: "dob" });

    const page = await ed.identity.query(api.auditLog.list, { paginationOpts: { numItems: 50, cursor: null }, action: "PHI_VIEW", leadId });
    expect(page.page).toHaveLength(1);
    const none = await ed.identity.query(api.auditLog.list, { paginationOpts: { numItems: 50, cursor: null }, action: "BREAK_GLASS" });
    expect(none.page).toHaveLength(0);

    await expect(nurse.identity.mutation(api.auditLog.exportRows, {})).rejects.toThrow();
    const res = await ed.identity.mutation(api.auditLog.exportRows, { action: "PHI_VIEW" });
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].Action).toBe("PHI_VIEW");
    expect(await auditOf(t, "AUDIT_EXPORT")).toHaveLength(1);
  });
});
