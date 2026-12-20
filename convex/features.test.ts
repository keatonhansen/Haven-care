import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { effectiveFeatures, featureForPath } from "./featuresLogic";

describe("feature rules", () => {
  it("community choice beats company default, which beats on", () => {
    const f = effectiveFeatures(
      [{ feature: "dining", enabled: false }, { feature: "vehicles", enabled: false }],
      [{ feature: "vehicles", enabled: true }],
    );
    expect(f.dining).toBe(false);
    expect(f.vehicles).toBe(true);
    expect(f.volunteers).toBe(true);
  });

  it("maps pages to sections", () => {
    expect(featureForPath("/volunteers/abc")).toBe("volunteers");
    expect(featureForPath("/volunteer/st_george")).toBe("volunteers");
    expect(featureForPath("/visitors/kiosk")).toBe("visitors");
    expect(featureForPath("/residents")).toBeNull();
    expect(featureForPath("/volunteersx")).toBeNull();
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
    return { identity, userId: me!._id };
  };
  return { a, b, corp: await make("corp", "corporate"), admin: await make("adm", "admin", a), cna: await make("cna", "cna", a), cna2: await make("cna2", "cna", a) };
}

describe("feature switches", () => {
  it("only admins switch their own community; corporate sets the default", async () => {
    const t = convexTest(schema, modules);
    const { a, b, corp, admin, cna } = await setup(t);
    await expect(cna.identity.mutation(api.features.set, { locationId: a, feature: "dining", enabled: false })).rejects.toThrow(/administrators/);
    await expect(admin.identity.mutation(api.features.set, { locationId: b, feature: "dining", enabled: false })).rejects.toThrow(/access/);
    await expect(admin.identity.mutation(api.features.set, { feature: "dining", enabled: false })).rejects.toThrow(/corporate/);

    await corp.identity.mutation(api.features.set, { feature: "dining", enabled: false });
    expect((await cna.identity.query(api.features.mine, {}))!.dining).toBe(false);
    // The community turns it back on for itself
    await admin.identity.mutation(api.features.set, { locationId: a, feature: "dining", enabled: true });
    expect((await cna.identity.query(api.features.mine, {}))!.dining).toBe(true);
    // ...and can go back to following the default
    await admin.identity.mutation(api.features.set, { locationId: a, feature: "dining", enabled: null });
    expect((await cna.identity.query(api.features.mine, {}))!.dining).toBe(false);
    const logs = await t.run((ctx) => ctx.db.query("audit_logs").collect());
    expect(logs.filter((l) => l.resourceType === "feature_setting")).toHaveLength(3);
  });

  it("blocks reads and writes on the server when a section is off", async () => {
    const t = convexTest(schema, modules);
    const { a, admin, cna, cna2 } = await setup(t);
    await admin.identity.mutation(api.features.set, { locationId: a, feature: "recognition", enabled: false });
    await expect(cna.identity.mutation(api.shoutouts.give, { toUserId: cna2.userId, value: "teamwork", message: "Thanks" })).rejects.toThrow(/turned off/);
    const range = { from: "2000-01-01T00:00:00.000Z", to: "2100-01-01T00:00:00.000Z" };
    expect(await cna.identity.query(api.shoutouts.board, range)).toBeNull();

    await admin.identity.mutation(api.features.set, { locationId: a, feature: "recognition", enabled: true });
    await cna.identity.mutation(api.shoutouts.give, { toUserId: cna2.userId, value: "teamwork", message: "Thanks" });
    expect((await cna.identity.query(api.shoutouts.board, range))!.total).toBe(1);
  });
});
