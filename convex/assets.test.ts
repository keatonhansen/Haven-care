import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { checkAsset, tagCode, warrantyState } from "./assetLogic";

describe("asset rules", () => {
  it("formats tags and warranty states", () => {
    expect(tagCode(7)).toBe("AST-0007");
    expect(warrantyState(undefined, "2026-12-16")).toBe("none");
    expect(warrantyState("2026-12-01", "2026-12-16")).toBe("expired");
    expect(warrantyState("2027-01-10", "2026-12-16")).toBe("expiring");
    expect(warrantyState("2028-01-10", "2026-12-16")).toBe("active");
  });

  it("validates fields", () => {
    expect(checkAsset({ name: " " })).toMatch(/Name/);
    expect(checkAsset({ name: "Freezer", purchaseDate: "2026-05-01", warrantyEnds: "2026-01-01" })).toMatch(/before/);
    expect(checkAsset({ name: "Freezer", costCents: 1.5 })).toMatch(/cost/);
    expect(checkAsset({ name: "Freezer", purchaseDate: "2026-05-01", costCents: 450000 })).toBeNull();
  });
});

async function setup() {
  const t = convexTest(schema, modules);
  const [home, other] = await t.run(async (ctx) => [
    await ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }),
    await ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }),
  ]);
  const make = async (subject: string, role: "maintenance" | "housekeeper" | "cna", loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return identity;
  };
  return {
    t, home, other,
    tech: await make("tech", "maintenance", home),
    keeper: await make("keeper", "housekeeper", home),
    cna: await make("cna", "cna", home),
    outsider: await make("out", "maintenance", other),
  };
}

describe("assets", () => {
  it("numbers tags per community and logs repairs with a work order", async () => {
    const s = await setup();
    const a = await s.tech.mutation(api.assets.create, { name: "Walk-in freezer", category: "kitchen", area: "Kitchen" });
    const b = await s.tech.mutation(api.assets.create, { name: "Dryer 2", category: "laundry" });
    const c = await s.outsider.mutation(api.assets.create, { name: "Generator", category: "electrical" });
    expect([a.tag, b.tag, c.tag]).toEqual(["AST-0001", "AST-0002", "AST-0001"]);

    const res = await s.keeper.mutation(api.assets.logEvent, {
      id: a.id, kind: "repair", date: "2026-12-01", summary: "Not holding temp", costCents: 12000, openWorkOrder: "urgent",
    });
    expect(res.workOrderId).not.toBeNull();
    const asset = await s.cna.query(api.assets.get, { id: a.id });
    expect(asset).toMatchObject({ status: "needs_repair", spentCents: 12000, canEdit: false });
    expect(asset?.events[0]).toMatchObject({ kind: "repair", workOrder: { status: "open" } });
    const order = await s.t.run((ctx) => ctx.db.get(res.workOrderId!));
    expect(order).toMatchObject({ priority: "urgent", description: "AST-0001 Walk-in freezer: Not holding temp", location: "Kitchen" });
  });

  it("limits changes by role and hides other communities", async () => {
    const s = await setup();
    const { id } = await s.tech.mutation(api.assets.create, { name: "Boiler", category: "hvac" });
    await expect(s.keeper.mutation(api.assets.create, { name: "X", category: "other" })).rejects.toThrow(/Only maintenance/);
    await expect(s.cna.mutation(api.assets.logEvent, { id, kind: "note", date: "2026-12-01", summary: "Noisy" })).rejects.toThrow(/can't log/);
    await expect(s.keeper.mutation(api.assets.setStatus, { id, status: "retired", reason: "Replaced", date: "2026-12-01" })).rejects.toThrow(/Only maintenance/);
    await s.keeper.mutation(api.assets.setStatus, { id, status: "out_of_service", reason: "Leaking", date: "2026-12-01" });
    await expect(s.keeper.mutation(api.assets.setStatus, { id, status: "needs_repair", date: "2026-12-01" })).rejects.toThrow(/what's wrong/);

    expect(await s.outsider.query(api.assets.get, { id })).toBeNull();
    expect(await s.outsider.query(api.assets.get, { id: "junk" })).toBeNull();
    await expect(s.outsider.mutation(api.assets.logEvent, { id, kind: "note", date: "2026-12-01", summary: "x" })).rejects.toThrow(/not found/);
    expect((await s.outsider.query(api.assets.list, {}))?.assets).toHaveLength(0);
  });
});
