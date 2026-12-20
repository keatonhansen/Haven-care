/**
 * Tests for the shared resident scope (residentServer.ts): every public function in a resident
 * module needs staff with a role and an unlocked, MFA-verified session, refuses ids from another
 * community, and has rows for residents the caller can't open filtered out of its results.
 * Uses plain `convexTest` (not staff.testkit) so sessions are created by hand.
 *
 * Also covers the first-admin bootstrap (HAVEN_BOOTSTRAP_ADMIN_EMAIL) and two ratchets that fail
 * when a new resident module or public function skips the scope.
 */
import { convexTest } from "convex-test";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { modules } from "./test.setup";

afterEach(() => vi.unstubAllEnvs());

type Role = "corporate" | "admin" | "nursing" | "cna" | "sales" | "maintenance";

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const locA = await ctx.db.insert("locations", { name: "A", slug: "a", isActive: true });
    const locB = await ctx.db.insert("locations", { name: "B", slug: "b", isActive: true });
    const seed = await ctx.db.insert("users", { tokenIdentifier: "seed" });
    const leadA = await ctx.db.insert("leads", { firstName: "Ruth", lastName: "Hale", stage: "moved_in", locationId: locA, createdBy: seed });
    const leadB = await ctx.db.insert("leads", { firstName: "Bo", lastName: "Lee", stage: "moved_in", locationId: locB, createdBy: seed });
    const vital = (leadId: Id<"leads">, pulse: number) =>
      ctx.db.insert("vitals", { leadId, recordedAt: "2026-12-20T15:00:00.000Z", recordedBy: seed, pulse });
    const vitalA = await vital(leadA, 70);
    const vitalB = await vital(leadB, 90);
    const appt = (leadId: Id<"leads">, title: string) =>
      ctx.db.insert("appointments", {
        leadId, title, type: "assessment", startTime: "2026-12-21T16:00:00.000Z", endTime: "2026-12-21T17:00:00.000Z",
        status: "scheduled", createdBy: seed,
      });
    await appt(leadA, "Ruth assessment");
    await appt(leadB, "Bo assessment");
    const orderA = await ctx.db.insert("work_orders", {
      leadId: leadA, locationId: locA, orderType: "tv_mount", priority: "normal", description: "Mount TV", status: "open", createdBy: seed,
    });
    return { locA, locB, leadA, leadB, vitalA, vitalB, orderA };
  });

  /** A signed-in person with a role (or none) at a community; an unlocked session unless `session: false`. */
  const as = async (subject: string, role: Role | null, locationId: Id<"locations"> = ids.locA, opts: { session?: boolean; locked?: boolean } = {}) => {
    const who = t.withIdentity({ subject, name: subject });
    await who.mutation(api.users.updateCurrentUser, {});
    const userId = await t.run(async (ctx) => {
      const u = await ctx.db.query("users").withIndex("by_token", (q) => q.eq("tokenIdentifier", `https://convex.test|${subject}`)).unique();
      await ctx.db.patch(u!._id, { ...(role ? { role } : {}), locationId });
      if (opts.session !== false) {
        const now = Date.now();
        await ctx.db.insert("staff_sessions", {
          userId: u!._id, startedAt: now, lastActivityAt: now, mfaVerifiedAt: now, ...(opts.locked ? { lockedAt: now } : {}),
        });
      }
      return u!._id;
    });
    return Object.assign(who, { userId });
  };
  return { t, as, ...ids };
}

const pulses = (rows: { pulse?: number }[]) => rows.map((r) => r.pulse);

describe("resident scope: who may call", () => {
  it("returns an empty list, not an error, to someone without an unlocked session, and refuses their changes", async () => {
    const { as, leadA, vitalA } = await setup();
    for (const who of [await as("nosession", "nursing", undefined, { session: false }), await as("locked", "nursing", undefined, { locked: true })]) {
      expect(await who.query(api.vitals.listForLead, { leadId: leadA })).toEqual([]);
      await expect(who.mutation(api.vitals.deleteVitals, { id: vitalA })).rejects.toThrow(/Unlock the screen/);
      await expect(who.mutation(api.vitals.logVitals, { leadId: leadA, recordedAt: "2026-12-20T16:00:00.000Z", pulse: 80 })).rejects.toThrow(/Unlock the screen/);
    }
  });

  it("gives a signed-in account without a role nothing", async () => {
    const { as, leadA } = await setup();
    const newbie = await as("newbie", null);
    expect(await newbie.query(api.vitals.listForLead, { leadId: leadA })).toEqual([]);
    expect(await newbie.query(api.appointments.listByRange, { startTime: "2026-12-01", endTime: "2027-01-01" })).toEqual([]);
    await expect(newbie.mutation(api.vitals.logVitals, { leadId: leadA, recordedAt: "2026-12-20T16:00:00.000Z" })).rejects.toThrow(/role/);
  });

  it("refuses a turned-off account", async () => {
    const { t, as, leadA } = await setup();
    const nurse = await as("off", "nursing");
    await t.run((ctx) => ctx.db.patch(nurse.userId, { isActive: false }));
    expect(await nurse.query(api.vitals.listForLead, { leadId: leadA })).toEqual([]);
  });

  it("refuses an anonymous caller", async () => {
    const { t, leadA } = await setup();
    expect((await t.query(api.vitals.listForLead, { leadId: leadA })) ?? []).toEqual([]);
    await expect(t.mutation(api.vitals.logVitals, { leadId: leadA, recordedAt: "2026-12-20T16:00:00.000Z" })).rejects.toThrow(/Not authenticated/);
  });
});

describe("resident scope: which records", () => {
  it("lets staff work with their own community's residents", async () => {
    const { as, leadA } = await setup();
    const nurse = await as("nurse", "nursing");
    expect(pulses(await nurse.query(api.vitals.listForLead, { leadId: leadA }))).toEqual([70]);
    await nurse.mutation(api.vitals.logVitals, { leadId: leadA, recordedAt: "2026-12-20T16:00:00.000Z", pulse: 72 });
    expect(pulses(await nurse.query(api.vitals.listForLead, { leadId: leadA }))).toEqual([72, 70]);
  });

  it("refuses a resident id from another community", async () => {
    const { as, leadB } = await setup();
    const nurse = await as("nurse", "nursing");
    expect(await nurse.query(api.vitals.listForLead, { leadId: leadB })).toEqual([]);
    // A single-record answer keeps its shape but carries none of the resident's values
    expect((await nurse.query(api.vitals.latestForLead, { leadId: leadB }))?.pulse ?? 0).toBe(0);
    await expect(nurse.mutation(api.vitals.logVitals, { leadId: leadB, recordedAt: "2026-12-20T16:00:00.000Z", pulse: 1 }))
      .rejects.toThrow(/isn't in your community/);
  });

  it("refuses the id of another community's record (a vitals reading), and leaves it alone", async () => {
    const { t, as, vitalB } = await setup();
    const nurse = await as("nurse", "nursing");
    await expect(nurse.mutation(api.vitals.deleteVitals, { id: vitalB })).rejects.toThrow(/isn't in your community/);
    await expect(nurse.mutation(api.vitals.updateVitals, { id: vitalB, pulse: 1 })).rejects.toThrow(/isn't in your community/);
    expect((await t.run((ctx) => ctx.db.get(vitalB)))?.pulse).toBe(90);
  });

  it("refuses another community's id given as a community", async () => {
    const { as, locB } = await setup();
    const nurse = await as("nurse", "nursing");
    await expect(nurse.mutation(api.workOrders.create, { locationId: locB, orderType: "general", priority: "normal", description: "x" }))
      .rejects.toThrow(/isn't in your community/);
  });

  it("filters other communities' residents out of lists that span residents", async () => {
    const { as, locB } = await setup();
    const range = { startTime: "2026-12-01", endTime: "2027-01-01" };
    const nurseA = await as("nurseA", "nursing");
    const nurseB = await as("nurseB", "nursing", locB);
    const corp = await as("corp", "corporate");
    expect((await nurseA.query(api.appointments.listByRange, range)).map((a) => a.title)).toEqual(["Ruth assessment"]);
    expect((await nurseB.query(api.appointments.listByRange, range)).map((a) => a.title)).toEqual(["Bo assessment"]);
    expect((await corp.query(api.appointments.listByRange, range)).map((a) => a.title).sort()).toEqual(["Bo assessment", "Ruth assessment"]);
  });

  it("lets corporate open every community", async () => {
    const { as, leadB, vitalB } = await setup();
    const corp = await as("corp", "corporate");
    expect(pulses(await corp.query(api.vitals.listForLead, { leadId: leadB }))).toEqual([90]);
    await corp.mutation(api.vitals.updateVitals, { id: vitalB, pulse: 88 });
  });

  it("opens another community's resident only while a break-glass grant is active", async () => {
    const { t, as, leadB, locB } = await setup();
    const nurse = await as("nurse", "nursing");
    const grant = (expiresAt: string) =>
      t.run((ctx) => ctx.db.insert("break_glass_grants", {
        userId: nurse.userId, userName: "nurse", leadId: leadB, locationId: locB, reason: "Covering a fall at B",
        grantedAt: new Date(Date.now() - 60_000).toISOString(), expiresAt,
      }));
    await grant(new Date(Date.now() - 1000).toISOString()); // expired
    expect(await nurse.query(api.vitals.listForLead, { leadId: leadB })).toEqual([]);
    await grant(new Date(Date.now() + 3_600_000).toISOString());
    expect(pulses(await nurse.query(api.vitals.listForLead, { leadId: leadB }))).toEqual([90]);
  });

  it("keeps clinical records from maintenance but leaves them their work orders", async () => {
    const { as, leadA, orderA } = await setup();
    const fixer = await as("fixer", "maintenance");
    expect(await fixer.query(api.vitals.listForLead, { leadId: leadA })).toEqual([]);
    await expect(fixer.mutation(api.vitals.logVitals, { leadId: leadA, recordedAt: "2026-12-20T16:00:00.000Z" })).rejects.toThrow(/isn't in your community/);
    expect((await fixer.query(api.workOrders.listForLead, { leadId: leadA })).map((o) => o._id)).toEqual([orderA]);
  });

  it("refuses an action for another community's resident before doing any work", async () => {
    vi.stubEnv("HERCULES_API_KEY", "test-key"); // the module builds its AI client on load
    const { as, leadB } = await setup();
    const nurse = await as("nurse", "nursing");
    await expect(nurse.action(api.clinicalNotesAI.generateClinicalNote, { leadId: leadB })).rejects.toThrow(/isn't in your community/);
    const locked = await as("locked", "nursing", undefined, { locked: true });
    await expect(locked.action(api.clinicalNotesAI.generateClinicalNote, { leadId: leadB })).rejects.toThrow(/Unlock the screen/);
  });

  it("leaves the token-based public functions open to people who aren't staff", async () => {
    const { t } = await setup();
    expect(await t.query(api.signRequests.getByToken, { token: "nope" })).toBeNull();
  });
});

describe("first-admin bootstrap", () => {
  const signIn = (t: ReturnType<typeof convexTest>, subject: string, email: string, emailVerified?: boolean) => {
    const who = t.withIdentity({ subject, name: subject, email, ...(emailVerified === undefined ? {} : { emailVerified }) });
    return who.mutation(api.users.updateCurrentUser, {}).then(async () => (await who.query(api.users.getCurrentUser, {}))!);
  };

  it("makes the named email corporate on first sign-in, ignoring case and spaces, and logs it", async () => {
    vi.stubEnv("HAVEN_BOOTSTRAP_ADMIN_EMAIL", " Keaton@Example.com ");
    const t = convexTest(schema, modules);
    expect((await signIn(t, "k", "keaton@example.com")).role).toBe("corporate");
    const logs = await t.run((ctx) => ctx.db.query("audit_logs").collect());
    expect(logs.some((l) => l.action === "role_bootstrap")).toBe(true);
  });

  it("gives anyone else no role", async () => {
    vi.stubEnv("HAVEN_BOOTSTRAP_ADMIN_EMAIL", "keaton@example.com");
    const t = convexTest(schema, modules);
    expect((await signIn(t, "x", "someone@example.com")).role).toBeUndefined();
  });

  it("does nothing once a corporate or admin account exists", async () => {
    vi.stubEnv("HAVEN_BOOTSTRAP_ADMIN_EMAIL", "keaton@example.com");
    const t = convexTest(schema, modules);
    await t.run((ctx) => ctx.db.insert("users", { tokenIdentifier: "boss", role: "admin" }));
    expect((await signIn(t, "k", "keaton@example.com")).role).toBeUndefined();
  });

  it("works only once: a second account with the same email gets nothing", async () => {
    vi.stubEnv("HAVEN_BOOTSTRAP_ADMIN_EMAIL", "keaton@example.com");
    const t = convexTest(schema, modules);
    expect((await signIn(t, "k1", "keaton@example.com")).role).toBe("corporate");
    expect((await signIn(t, "k2", "keaton@example.com")).role).toBeUndefined();
  });

  it("refuses an email the sign-in provider marks unverified", async () => {
    vi.stubEnv("HAVEN_BOOTSTRAP_ADMIN_EMAIL", "keaton@example.com");
    const t = convexTest(schema, modules);
    expect((await signIn(t, "k", "keaton@example.com", false)).role).toBeUndefined();
  });

  it("promotes an existing role-less account when its owner signs in again", async () => {
    const t = convexTest(schema, modules);
    expect((await signIn(t, "k", "keaton@example.com")).role).toBeUndefined();
    vi.stubEnv("HAVEN_BOOTSTRAP_ADMIN_EMAIL", "keaton@example.com");
    expect((await signIn(t, "k", "keaton@example.com")).role).toBe("corporate");
  });

  it("is off when the variable isn't set", async () => {
    const t = convexTest(schema, modules);
    expect((await signIn(t, "k", "keaton@example.com")).role).toBeUndefined();
  });
});

describe("ratchets", () => {
  const dir = dirname(fileURLToPath(import.meta.url));
  const sources = readdirSync(dir)
    .filter((f) => f.endsWith(".ts") && f.split(".").length === 2)
    .map((f) => ({ name: f.slice(0, -3), text: readFileSync(join(dir, f), "utf8") }));

  /**
   * Modules that touch residents but build public functions straight from _generated/server.
   * Each one checks access itself; adding to this list needs the same review.
   */
  const HAND_SCOPED = new Set([
    "auditLog", // admin-only viewer; logRecordAccess checks the record itself
    "documents", "medications", "recordings", "security", // scoped by hand (review holes, milestone)
    "familyDigests", "familyPaymentsActions", "familyPortal", "physicianPortal", "webInquiry", // portal / token / public form checks
  ]);

  it("every resident module uses the scoped builders, or is on the hand-scoped list", () => {
    const unscoped = sources
      .filter(({ text }) => /leadId|"leads"/.test(text) && /= (query|mutation|action)\(/.test(text))
      .filter(({ text }) => {
        const m = text.match(/import\s*\{([^}]*)\}\s*from\s*"\.\/_generated\/server(?:\.js)?"/);
        if (!m) return false;
        const names = m[1].split(",").map((p) => p.trim()).filter((p) => p && !p.startsWith("type ")).map((p) => p.split(" as ").pop()!.trim());
        return names.some((n) => n === "query" || n === "mutation" || n === "action");
      })
      .map(({ name }) => name)
      .filter((name) => !HAND_SCOPED.has(name));
    expect(unscoped).toEqual([]);
  });

  it("only the listed functions skip the scope with publicQuery / publicMutation / publicAction", () => {
    const found = sources.flatMap(({ name, text }) =>
      [...text.matchAll(/export const (\w+) = public(?:Query|Mutation|Action)\(/g)].map((m) => `${name}.${m[1]}`),
    );
    expect(found.sort()).toEqual([
      "familyMessaging.familyGetMessages", "familyMessaging.familyMarkRead", "familyMessaging.familySendMessage",
      "familyPayments.hasBillingAccess", "familyPayments.statement",
      "lifeStory.familySuggest", "lifeStory.familyView", "lifeStory.familyWithdraw",
      "signRequests.generateUploadUrl", "signRequests.getByToken", "signRequests.submitSignature",
      "visitorLog.kioskBoard", "visitorLog.signIn", "visitorLog.signOut",
    ]);
  });
});
