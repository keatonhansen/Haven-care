import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { DEFAULT_RULE, PIN_LOCK_MINUTES, effectiveRule, idleLimitFor, idlePhase, idlePlan } from "./autoLockLogic";

describe("auto-lock rules", () => {
  it("locks with a PIN after at most 10 minutes; signs out without one", () => {
    const shared = { idleMinutes: 30, appliesTo: "shared" as const };
    expect(idlePlan(shared, true, true)).toEqual({ mode: "lock", minutes: PIN_LOCK_MINUTES });
    expect(idlePlan(shared, true, false)).toEqual({ mode: "sign_out", minutes: 30 });
    // A stricter community time still wins
    expect(idlePlan({ idleMinutes: 5, appliesTo: "all" }, false, true)).toEqual({ mode: "lock", minutes: 5 });
    // Personal devices outside the rule are left alone
    expect(idlePlan(shared, false, true)).toBeNull();
  });

  it("community beats company beats built-in default", () => {
    const company = { idleMinutes: 5, appliesTo: "all" as const };
    const community = { idleMinutes: 30, appliesTo: "shared" as const };
    expect(effectiveRule(null, null)).toEqual(DEFAULT_RULE);
    expect(effectiveRule(company, null)).toEqual(company);
    expect(effectiveRule(company, community)).toEqual(community);
  });

  it("only signs out shared devices unless set to every device", () => {
    expect(idleLimitFor({ idleMinutes: 15, appliesTo: "shared" }, false)).toBeNull();
    expect(idleLimitFor({ idleMinutes: 15, appliesTo: "shared" }, true)).toBe(15);
    expect(idleLimitFor({ idleMinutes: 15, appliesTo: "all" }, false)).toBe(15);
    expect(idleLimitFor({ idleMinutes: 0, appliesTo: "all" }, true)).toBeNull();
  });

  it("warns for the last minute, then expires", () => {
    const min = 60_000;
    expect(idlePhase(13 * min, 15)).toEqual({ phase: "active" });
    expect(idlePhase(14 * min, 15)).toEqual({ phase: "warning", secondsLeft: 60 });
    expect(idlePhase(14.5 * min, 15)).toEqual({ phase: "warning", secondsLeft: 30 });
    expect(idlePhase(15 * min, 15)).toEqual({ phase: "expired" });
    // A device that slept well past the limit expires straight away
    expect(idlePhase(120 * min, 15)).toEqual({ phase: "expired" });
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const a = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const b = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, role: "corporate" | "admin" | "cna", loc?: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return identity;
  };
  return { a, b, corp: await make("corp", "corporate"), admin: await make("adm", "admin", a), cna: await make("cna", "cna", a) };
}

describe("auto-lock settings", () => {
  it("admins set their own community; corporate sets the default", async () => {
    const t = convexTest(schema, modules);
    const { a, b, corp, admin, cna } = await setup(t);
    const rule = { idleMinutes: 5, appliesTo: "all" as const };

    await expect(cna.mutation(api.autoLock.set, { locationId: a, rule })).rejects.toThrow(/administrators/);
    await expect(admin.mutation(api.autoLock.set, { locationId: b, rule })).rejects.toThrow(/access/);
    await expect(admin.mutation(api.autoLock.set, { rule })).rejects.toThrow(/corporate/);
    await expect(admin.mutation(api.autoLock.set, { locationId: a, rule: { idleMinutes: 7, appliesTo: "all" } })).rejects.toThrow(/listed/);
    expect(await cna.query(api.autoLock.overview, {})).toBeNull();

    expect(await cna.query(api.autoLock.mine, {})).toEqual(DEFAULT_RULE);
    await corp.mutation(api.autoLock.set, { rule: { idleMinutes: 10, appliesTo: "shared" } });
    expect(await cna.query(api.autoLock.mine, {})).toEqual({ idleMinutes: 10, appliesTo: "shared" });

    await admin.mutation(api.autoLock.set, { locationId: a, rule });
    expect(await cna.query(api.autoLock.mine, {})).toEqual(rule);
    expect((await admin.query(api.autoLock.overview, {}))!.overridden).toBe(true);

    await admin.mutation(api.autoLock.set, { locationId: a, rule: null });
    expect(await cna.query(api.autoLock.mine, {})).toEqual({ idleMinutes: 10, appliesTo: "shared" });

    const logs = await t.run((ctx) => ctx.db.query("audit_logs").collect());
    expect(logs.filter((l) => l.resourceType === "auto_lock_setting")).toHaveLength(3);
  });
});
