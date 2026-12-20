import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { api } from "../convex/_generated/api";
import { MIN, newResident, setup, signIn } from "./helpers";

const T0 = Date.parse("2026-12-15T15:00:00Z"); // 08:00 in St. George (America/Denver)
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0); });
afterEach(() => vi.useRealTimers());
const advance = (ms: number) => vi.setSystemTime(Date.now() + ms);
const code = (e: any) => e?.data?.code;
async function rejects(p: Promise<unknown>, c: string) {
  try { await p; } catch (e) { expect(code(e)).toBe(c); return; }
  throw new Error(`expected ${c}, but the call succeeded`);
}

describe("rule 1: MFA", () => {
  test("resident data is unreachable until an authenticator code passes", async () => {
    const { t, ids } = await setup();
    const as = t.withIdentity({ subject: ids.nurse });
    const { sessionId } = await as.mutation(api.sessions.start, {});
    await rejects(as.query(api.residents.list, { sessionId }), "NEEDS_MFA");
  });
  test("a wrong code fails and a used code can't be reused", async () => {
    const { t, ids } = await setup();
    const { as, totp } = await signIn(t, ids.nurse);
    const { sessionId: s2 } = await as.mutation(api.sessions.start, {});
    await rejects(as.mutation(api.mfa.verify, { sessionId: s2, code: "000000" }), "BAD_CODE");
    // The enrollment code from the same 30 s step was already used.
    await rejects(as.mutation(api.mfa.verify, { sessionId: s2, code: totp.generate({ timestamp: Date.now() }) }), "BAD_CODE");
    advance(30_000);
    await as.mutation(api.mfa.verify, { sessionId: s2, code: totp.generate({ timestamp: Date.now() }) });
    expect((await as.query(api.residents.list, { sessionId: s2 })).length).toBeGreaterThan(0);
  });
  test("a signed-up account with no invite has no role and can't start a session", async () => {
    const { t, ids } = await setup();
    await rejects(t.withIdentity({ subject: ids.noRole }).mutation(api.sessions.start, {}), "NO_ROLE");
  });
  test("invite codes give a role once", async () => {
    const { t, ids } = await setup();
    const { as, sessionId } = await signIn(t, ids.admin);
    const { code: c } = await as.mutation(api.staff.createInvite, { sessionId, name: "New Tech", role: "med_tech" });
    const newbie = t.withIdentity({ subject: ids.noRole });
    await newbie.mutation(api.staff.redeemInvite, { code: c.toLowerCase() });
    expect((await newbie.query(api.sessions.me, {})).role).toBe("med_tech");
    const other = await t.run((ctx: any) => ctx.db.insert("users", { name: "x", active: true }));
    await rejects(t.withIdentity({ subject: other }).mutation(api.staff.redeemInvite, { code: c }), "BAD_INVITE");
    // An admin can't mint corporate accounts.
    await rejects(as.mutation(api.staff.createInvite, { sessionId, name: "Boss", role: "corporate" }), "FORBIDDEN");
  });
  test("admins reset someone else's MFA (ends their sessions), never their own or corporate's", async () => {
    const { t, ids } = await setup();
    const nurse = await signIn(t, ids.nurse);
    const { as, sessionId } = await signIn(t, ids.admin);
    await rejects(as.mutation(api.staff.resetMfa, { sessionId, userId: ids.admin }), "FORBIDDEN");
    await rejects(as.mutation(api.staff.resetMfa, { sessionId, userId: ids.corp }), "FORBIDDEN");
    await as.mutation(api.staff.resetMfa, { sessionId, userId: ids.nurse });
    await rejects(nurse.as.query(api.residents.list, { sessionId: nurse.sessionId }), "ENDED");
    const { sessionId: s2, mfaEnrolled } = await nurse.as.mutation(api.sessions.start, {});
    expect(mfaEnrolled).toBe(false);
    await rejects(nurse.as.query(api.residents.list, { sessionId: s2 }), "NEEDS_MFA");
    // Nurses can't reset anyone.
    await rejects(nurse.as.mutation(api.staff.resetMfa, { sessionId: s2, userId: ids.medtech }), "NEEDS_MFA");
  });
});

describe("rule 2: auto-lock and 12-hour sessions", () => {
  test("10 minutes idle locks; only the owner's PIN unlocks", async () => {
    const { t, ids } = await setup();
    const { as, sessionId } = await signIn(t, ids.nurse, "2580");
    await signIn(t, ids.medtech, "1357");
    advance(9 * MIN);
    await as.query(api.residents.list, { sessionId });
    advance(1 * MIN + 1000); // convex-test stamps writes 1ms after the clock
    await rejects(as.query(api.residents.list, { sessionId }), "LOCKED");
    // Someone else's PIN doesn't work.
    expect((await as.mutation(api.sessions.unlockWithPin, { sessionId, pin: "1357" })).ok).toBe(false);
    expect((await as.mutation(api.sessions.unlockWithPin, { sessionId, pin: "2580" })).ok).toBe(true);
    await as.query(api.residents.list, { sessionId });
    // Another signed-in user can't use this session at all.
    const other = t.withIdentity({ subject: ids.medtech });
    await rejects(other.mutation(api.sessions.unlockWithPin, { sessionId, pin: "1357" }), "NO_SESSION");
  });
  test("activity resets the idle timer", async () => {
    const { t, ids } = await setup();
    const { as, sessionId } = await signIn(t, ids.nurse);
    for (let i = 0; i < 3; i++) { advance(8 * MIN); await as.mutation(api.sessions.heartbeat, { sessionId }); }
    await as.query(api.residents.list, { sessionId });
  });
  test("5 wrong PINs end the session", async () => {
    const { t, ids } = await setup();
    const { as, sessionId } = await signIn(t, ids.nurse);
    await as.mutation(api.sessions.lock, { sessionId });
    for (let i = 0; i < 4; i++) expect((await as.mutation(api.sessions.unlockWithPin, { sessionId, pin: "9999" })).signedOut).toBe(false);
    expect((await as.mutation(api.sessions.unlockWithPin, { sessionId, pin: "9999" })).signedOut).toBe(true);
    await rejects(as.mutation(api.sessions.unlockWithPin, { sessionId, pin: "2580" }), "ENDED");
  });
  test("12 hours ends the session even with constant activity", async () => {
    const { t, ids } = await setup();
    const { as, sessionId } = await signIn(t, ids.nurse);
    for (let i = 0; i < 89; i++) { advance(8 * MIN); await as.mutation(api.sessions.heartbeat, { sessionId }); }
    advance(9 * MIN); // 12h 01m
    await rejects(as.query(api.residents.list, { sessionId }), "EXPIRED");
    await rejects(as.mutation(api.sessions.unlockWithPin, { sessionId, pin: "2580" }), "EXPIRED");
  });
  test("weak PINs are refused", async () => {
    const { t, ids } = await setup();
    const { as, sessionId } = await signIn(t, ids.nurse);
    await rejects(as.mutation(api.sessions.setPin, { sessionId, pin: "1111" }), "WEAK_PIN");
    await rejects(as.mutation(api.sessions.setPin, { sessionId, pin: "12a4" }), "BAD_PIN");
  });
});

describe("rule 3: audit trail", () => {
  test("a record can't be read without a logged view, and views are logged", async () => {
    const { t, ids } = await setup();
    const { as, sessionId } = await signIn(t, ids.nurse);
    await rejects(as.query(api.residents.get, { sessionId, residentId: ids.resident }), "NOT_OPENED");
    await as.mutation(api.residents.open, { sessionId, residentId: ids.resident });
    const rec = await as.query(api.residents.get, { sessionId, residentId: ids.resident });
    expect(rec.resident.lastName).toBe("Resident");
    const rows = await t.run((ctx: any) => ctx.db.query("audit").collect());
    const view = rows.find((r: any) => r.action === "view");
    expect(view).toMatchObject({ userId: ids.nurse, residentId: ids.resident, clientInfo: "vitest" });
    expect(rows.map((r: any) => r.action)).toEqual(expect.arrayContaining(["sign_in", "mfa_enrolled", "view"]));
  });
  test("print is logged", async () => {
    const { t, ids } = await setup();
    const { as, sessionId } = await signIn(t, ids.nurse);
    await as.mutation(api.residents.open, { sessionId, residentId: ids.resident, purpose: "print", section: "face sheet" });
    const rows = await t.run((ctx: any) => ctx.db.query("audit").collect());
    expect(rows.some((r: any) => r.action === "print" && r.detail === "face sheet")).toBe(true);
  });
  test("viewer and CSV are admin/corporate only; the export is logged; CSV can't inject formulas", async () => {
    const { t, ids } = await setup();
    const nurse = await signIn(t, ids.nurse);
    await rejects(nurse.as.query(api.audit.list, { sessionId: nurse.sessionId }), "FORBIDDEN");
    await rejects(nurse.as.mutation(api.audit.exportCsv, { sessionId: nurse.sessionId }), "FORBIDDEN");
    await t.run((ctx: any) => ctx.db.insert("audit", { at: Date.now(), userId: ids.nurse, userName: "=HYPERLINK(1)", action: "view", flagged: false, communityId: ids.abbington }));
    const { as, sessionId } = await signIn(t, ids.admin);
    const rows = await as.query(api.audit.list, { sessionId, userId: ids.nurse });
    expect(rows.every((r: any) => r.userId === ids.nurse)).toBe(true);
    const out = await as.mutation(api.audit.exportCsv, { sessionId });
    expect(out.csv).toContain(`"'=HYPERLINK(1)"`);
    const after = await as.query(api.audit.list, { sessionId, action: "audit_export" });
    expect(after).toHaveLength(1);
  });
  test("an admin sees only their community's audit rows; corporate sees all", async () => {
    const { t, ids } = await setup();
    const other = await signIn(t, ids.otherNurse);
    await other.as.mutation(api.residents.open, { sessionId: other.sessionId, residentId: ids.residentOther });
    const admin = await signIn(t, ids.admin);
    const a = await admin.as.query(api.audit.list, { sessionId: admin.sessionId, residentId: ids.residentOther });
    expect(a).toHaveLength(0);
    const corp = await signIn(t, ids.corp);
    const c = await corp.as.query(api.audit.list, { sessionId: corp.sessionId, residentId: ids.residentOther });
    expect(c.length).toBeGreaterThan(0);
  });
  test("append-only: no code path patches, replaces or deletes audit rows", () => {
    const files: string[] = [];
    const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) { if (f !== "_generated") walk(p); } else if (p.endsWith(".ts")) files.push(p); } };
    walk(join(__dirname, "../convex"));
    const offenders: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      // Any patch/replace/delete on an id that came from the audit table, or a generic writer by table name.
      if (/query\(\s*"audit"\s*\)[\s\S]{0,400}?\.(patch|replace|delete)\(/.test(src)) offenders.push(f);
      if (/(patch|replace|delete)\([^)]*audit/i.test(src)) offenders.push(f);
      const inserts = src.match(/insert\(\s*"audit"/g)?.length ?? 0;
      if (inserts && !f.endsWith(join("lib", "core.ts"))) offenders.push(`${f} (inserts audit outside writeAudit)`);
    }
    expect(offenders).toEqual([]);
    // And there is no public function that writes to it by table name.
    expect(files.some((f) => /db\.(patch|replace|delete)\(\s*(args|a)\.\w+/.test(readFileSync(f, "utf8")))).toBe(false);
  });
});

describe("rule 4: break-glass", () => {
  test("no access to another community until a 15+ character reason; lasts 1 hour; ED alerted", async () => {
    const { t, ids } = await setup();
    const { as, sessionId } = await signIn(t, ids.otherNurse);
    await rejects(as.mutation(api.residents.open, { sessionId, residentId: ids.resident }), "NEEDS_BREAK_GLASS");
    await rejects(as.mutation(api.residents.breakGlass, { sessionId, residentId: ids.resident, reason: "emergency" }), "INVALID");
    await as.mutation(api.residents.breakGlass, { sessionId, residentId: ids.resident, reason: "Fall in hallway, need allergy list" });
    await as.mutation(api.residents.open, { sessionId, residentId: ids.resident });
    const rec = await as.query(api.residents.get, { sessionId, residentId: ids.resident });
    expect(rec.access).toBe("break_glass");
    expect(rec.canEdit).toBe(false);
    const audit = await t.run((ctx: any) => ctx.db.query("audit").collect());
    expect(audit.find((r: any) => r.action === "break_glass")).toMatchObject({ flagged: true });
    const notes = await t.run((ctx: any) => ctx.db.query("notifications").collect());
    expect(notes.map((n: any) => n.userId)).toEqual([ids.ed]);
    advance(61 * MIN);
    await as.mutation(api.sessions.heartbeat, { sessionId }).catch(() => {});
    const { as: as2, sessionId: s2 } = { as, sessionId };
    await as2.mutation(api.sessions.unlockWithPin, { sessionId: s2, pin: "2580" });
    await rejects(as2.query(api.residents.get, { sessionId: s2, residentId: ids.resident }), "NEEDS_BREAK_GLASS");
  });
  test("acting administrator is alerted; corporate when the community has no ED", async () => {
    const { t, ids } = await setup();
    await t.run(async (ctx: any) => {
      await ctx.db.patch(ids.ed, { title: "Business Office" });
      await ctx.db.patch(ids.admin, { actingAdministrator: true });
    });
    const { as, sessionId } = await signIn(t, ids.otherNurse);
    await as.mutation(api.residents.breakGlass, { sessionId, residentId: ids.resident, reason: "Covering a night shift emergency" });
    await t.run((ctx: any) => ctx.db.patch(ids.admin, { actingAdministrator: false }));
    await as.mutation(api.residents.breakGlass, { sessionId, residentId: ids.resident, reason: "Second emergency on the same night" });
    const notes = await t.run((ctx: any) => ctx.db.query("notifications").collect());
    expect(notes.map((n: any) => n.userId)).toEqual([ids.admin, ids.corp]);
  });
  test("a grant belongs to one session and one resident", async () => {
    const { t, ids } = await setup();
    const { as, sessionId } = await signIn(t, ids.otherNurse);
    await as.mutation(api.residents.breakGlass, { sessionId, residentId: ids.resident, reason: "Fall in hallway, need allergy list" });
    advance(30_000);
    const { sessionId: s2 } = await as.mutation(api.sessions.start, {});
    const doc: any = await t.run((ctx: any) => ctx.db.query("mfa").collect());
    const { TOTP, Secret } = await import("otpauth");
    const secret = doc.find((m: any) => m.userId === ids.otherNurse).secret;
    await as.mutation(api.mfa.verify, { sessionId: s2, code: new TOTP({ secret: Secret.fromBase32(secret) }).generate({ timestamp: Date.now() }) });
    await rejects(as.mutation(api.residents.open, { sessionId: s2, residentId: ids.resident }), "NEEDS_BREAK_GLASS");
  });
});

describe("rule 5: masking", () => {
  test("SSN, DOB and diagnoses are hidden until revealed, and each reveal is logged", async () => {
    const { t, ids } = await setup();
    const { as, sessionId } = await signIn(t, ids.nurse);
    await as.mutation(api.residents.open, { sessionId, residentId: ids.resident });
    const { resident } = await as.query(api.residents.get, { sessionId, residentId: ids.resident });
    const json = JSON.stringify(resident);
    expect(json).not.toContain("1234");
    expect(json).not.toContain("1938");
    expect(json).not.toContain("Fake diagnosis");
    expect((await as.mutation(api.residents.reveal, { sessionId, residentId: ids.resident, field: "ssn" })).value).toBe("000-00-1234");
    const rows = await t.run((ctx: any) => ctx.db.query("audit").collect());
    expect(rows.filter((r: any) => r.action === "reveal").map((r: any) => r.detail)).toEqual(["ssn"]);
  });
  test("the list never carries masked fields", async () => {
    const { t, ids } = await setup();
    const { as, sessionId } = await signIn(t, ids.nurse);
    const json = JSON.stringify(await as.query(api.residents.list, { sessionId }));
    expect(json).not.toMatch(/1938|1234|Fake diagnosis/);
  });
});

describe("rule 6: roles and per-person overrides", () => {
  test("role defaults hold on the server", async () => {
    const { t, ids } = await setup();
    const sales = await signIn(t, ids.sales);
    expect((await sales.as.query(api.residents.list, { sessionId: sales.sessionId })).length).toBe(1);
    await rejects(sales.as.mutation(api.residents.open, { sessionId: sales.sessionId, residentId: ids.resident }), "NEEDS_BREAK_GLASS");
    const cg = await signIn(t, ids.caregiver);
    await cg.as.mutation(api.residents.open, { sessionId: cg.sessionId, residentId: ids.resident });
    await rejects(cg.as.query(api.meds.medPass, { sessionId: cg.sessionId, date: "2026-12-15", shift: "day" }), "FORBIDDEN");
  });
  test("an override wins over the role, both ways, and is logged", async () => {
    const { t, ids } = await setup();
    const admin = await signIn(t, ids.admin);
    const cg = await signIn(t, ids.caregiver);
    await admin.as.mutation(api.staff.setOverride, { sessionId: admin.sessionId, userId: ids.caregiver, capability: "emar.use", granted: true });
    await cg.as.query(api.meds.medPass, { sessionId: cg.sessionId, date: "2026-12-15", shift: "day" });
    await admin.as.mutation(api.staff.setOverride, { sessionId: admin.sessionId, userId: ids.nurse, capability: "resident.edit", granted: false });
    const nurse = await signIn(t, ids.nurse);
    await rejects(nurse.as.mutation(api.residents.create, { sessionId: nurse.sessionId, data: newResident() }), "FORBIDDEN");
    await admin.as.mutation(api.staff.setOverride, { sessionId: admin.sessionId, userId: ids.nurse, capability: "resident.edit", granted: null });
    await nurse.as.mutation(api.residents.create, { sessionId: nurse.sessionId, data: newResident() });
    await rejects(admin.as.mutation(api.staff.setOverride, { sessionId: admin.sessionId, userId: ids.admin, capability: "audit.view", granted: true }), "FORBIDDEN");
    const rows = await t.run((ctx: any) => ctx.db.query("audit").collect());
    expect(rows.filter((r: any) => r.action === "permission_change")).toHaveLength(3);
  });
});

