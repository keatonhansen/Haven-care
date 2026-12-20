import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { appliesTo, checkPolicy } from "./policyLogic";

describe("policy rules", () => {
  it("targets roles and validates", () => {
    expect(appliesTo(undefined, "cna")).toBe(true);
    expect(appliesTo([], undefined)).toBe(true);
    expect(appliesTo(["nursing"], "cna")).toBe(false);
    expect(checkPolicy({ title: "X", body: " ", effectiveDate: "2026-12-01", hasFile: false })).toMatch(/attach/);
    expect(checkPolicy({ title: "X", body: "", effectiveDate: "2026-12-01", hasFile: true })).toBeNull();
  });
});

async function setup() {
  const t = convexTest(schema, modules);
  const [home, other] = await t.run(async (ctx) => [
    await ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }),
    await ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }),
  ]);
  const make = async (subject: string, role: "corporate" | "admin" | "cna" | "nursing", loc?: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return identity;
  };
  return {
    corp: await make("corp", "corporate"), admin: await make("admin", "admin", home), cna: await make("cna", "cna", home),
    nurse: await make("nurse", "nursing", home), far: await make("far", "cna", other), home,
  };
}

const base = { kind: "policy" as const, category: "Medications", title: "Med Pass", body: "## Steps\n1. Verify", effectiveDate: "2026-12-01", requiresAck: true, audience: [] };

describe("policies", () => {
  it("tracks acknowledgments per version and audience", async () => {
    const s = await setup();
    await expect(s.cna.mutation(api.policies.create, { ...base, companyWide: false })).rejects.toThrow(/Only administrators/);
    await expect(s.admin.mutation(api.policies.create, { ...base, companyWide: true })).rejects.toThrow(/Only corporate/);
    const id = await s.admin.mutation(api.policies.create, { ...base, companyWide: false });
    const nursesOnly = await s.admin.mutation(api.policies.create, { ...base, title: "Wound care", audience: ["nursing"], companyWide: false });

    expect(await s.cna.query(api.policies.myPending, {})).toBe(1);
    expect(await s.nurse.query(api.policies.myPending, {})).toBe(2);
    await expect(s.cna.mutation(api.policies.acknowledge, { id: nursesOnly, version: 1 })).rejects.toThrow(/doesn't need/);
    await expect(s.far.mutation(api.policies.acknowledge, { id, version: 1 })).rejects.toThrow(/not found/);
    expect(await s.far.query(api.policies.get, { id })).toBeNull();
    await s.cna.mutation(api.policies.acknowledge, { id, version: 1 });
    expect(await s.cna.query(api.policies.myPending, {})).toBe(0);

    let detail = await s.admin.query(api.policies.get, { id });
    expect(detail?.roster.filter((r) => r.acknowledgedAt).length).toBe(1);

    await expect(s.admin.mutation(api.policies.update, { ...base, id, newVersion: true })).rejects.toThrow(/what changed/);
    await s.admin.mutation(api.policies.update, { ...base, id, newVersion: true, changeNote: "New step", keepFile: true });
    await expect(s.cna.mutation(api.policies.acknowledge, { id, version: 1 })).rejects.toThrow(/newer version/);
    expect(await s.cna.query(api.policies.myPending, {})).toBe(1);
    detail = await s.admin.query(api.policies.get, { id });
    expect(detail?.version).toBe(2);
    expect(detail?.roster.every((r) => !r.acknowledgedAt)).toBe(true);
  });

  it("shares company-wide policies with every community", async () => {
    const s = await setup();
    await s.corp.mutation(api.policies.create, { ...base, title: "Handbook", kind: "handbook" as const, companyWide: true });
    expect(await s.far.query(api.policies.myPending, {})).toBe(1);
    const list = await s.cna.query(api.policies.list, {});
    expect(list?.policies.map((p) => [p.title, p.companyWide])).toEqual([["Handbook", true]]);
    const id = list!.policies[0]._id;
    await expect(s.admin.mutation(api.policies.setArchived, { id, archived: true })).rejects.toThrow(/Only corporate/);
    await s.corp.mutation(api.policies.setArchived, { id, archived: true });
    expect(await s.far.query(api.policies.myPending, {})).toBe(0);
  });
});
