import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { checkDesignation, stateOf } from "./actingAdminLogic";

describe("acting administrator rules", () => {
  it("validates dates", () => {
    expect(checkDesignation({ startDate: "2026-12-20", endDate: "2026-12-18" }, "2026-12-16")).toMatch(/before/);
    expect(checkDesignation({ startDate: "2026-12-01", endDate: "2026-12-10" }, "2026-12-16")).toMatch(/over/);
    expect(checkDesignation({ startDate: "2026-12-16", endDate: "2027-06-30" }, "2026-12-16")).toMatch(/120 days/);
    expect(checkDesignation({ startDate: "2026-12-14", endDate: "2026-12-20" }, "2026-12-16")).toBeNull();
  });
  it("works out the state", () => {
    expect(stateOf({ startDate: "2026-12-14", endDate: "2026-12-20" }, "2026-12-16")).toBe("active");
    expect(stateOf({ startDate: "2026-12-18", endDate: "2026-12-20" }, "2026-12-16")).toBe("upcoming");
    expect(stateOf({ startDate: "2026-12-01", endDate: "2026-12-05" }, "2026-12-16")).toBe("ended");
    expect(stateOf({ startDate: "2026-12-14", endDate: "2026-12-20", revokedAt: "x" }, "2026-12-16")).toBe("revoked");
  });
});

async function setup() {
  const t = convexTest(schema, modules);
  const [home, other] = await t.run(async (ctx) => [
    await ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }),
    await ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }),
  ]);
  const make = async (subject: string, name: string, role: "admin" | "nursing" | "cna", loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return { identity, id: me!._id };
  };
  return {
    t, home,
    admin: await make("admin", "Ann Admin", "admin", home),
    don: await make("don", "Dana DON", "nursing", home),
    cna: await make("cna", "Cal CNA", "cna", home),
    far: await make("far", "Fran Far", "nursing", other),
  };
}

describe("acting administrator", () => {
  it("designates, notifies, blocks overlaps and shows to all staff", async () => {
    const s = await setup();
    const base = { absentName: "Ann Admin", startDate: "2026-12-14", endDate: "2026-12-20", today: "2026-12-16" };
    await expect(s.don.identity.mutation(api.actingAdmin.designate, { ...base, actingUserId: s.don.id })).rejects.toThrow(/Only administrators/);
    await expect(s.admin.identity.mutation(api.actingAdmin.designate, { ...base, actingUserId: s.far.id })).rejects.toThrow(/active staff/);
    await expect(s.admin.identity.mutation(api.actingAdmin.designate, { ...base, actingUserId: s.admin.id })).rejects.toThrow(/person who is away/);
    const id = await s.admin.identity.mutation(api.actingAdmin.designate, { ...base, actingUserId: s.don.id });
    await expect(s.admin.identity.mutation(api.actingAdmin.designate, { ...base, actingUserId: s.cna.id, startDate: "2026-12-19", endDate: "2026-12-22" })).rejects.toThrow(/already designated/);

    const view = await s.cna.identity.query(api.actingAdmin.overview, { today: "2026-12-16" });
    expect(view?.active?.actingName).toBe("Dana DON");
    expect(view?.canManage).toBe(false);
    expect(view?.candidates).toEqual([]);
    expect((await s.far.identity.query(api.actingAdmin.overview, { today: "2026-12-16" }))?.active).toBeNull();
    const notes = await s.t.run((ctx) => ctx.db.query("notifications").collect());
    expect(notes.map((n) => [n.userId, n.type])).toEqual([[s.don.id, "acting_admin"]]);

    await expect(s.far.identity.mutation(api.actingAdmin.revoke, { id })).rejects.toThrow(/not found/);
    await s.admin.identity.mutation(api.actingAdmin.revoke, { id });
    const after = await s.cna.identity.query(api.actingAdmin.overview, { today: "2026-12-16" });
    expect(after?.active).toBeNull();
    expect(after?.history[0]).toMatchObject({ state: "revoked", revokedByName: "Ann Admin" });
  });
});
