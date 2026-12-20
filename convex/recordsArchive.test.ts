import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { keepUntil, retentionStatus, safeName } from "./recordsRetentionLogic";

describe("retention rules", () => {
  it("keeps records four years", () => {
    expect(keepUntil("2022-12-16")).toBe("2026-12-16");
    expect(retentionStatus("2022-12-16", "2026-12-16")).toBe("eligible");
    expect(retentionStatus("2023-01-02", "2026-12-16")).toBe("keep");
    expect(retentionStatus(undefined, "2026-12-16")).toBe("no_date");
    expect(safeName('a/b:c*"d')).toBe("a_b_c_d");
  });
});

async function setup() {
  const t = convexTest(schema, modules);
  const [home, other] = await t.run(async (ctx) => [
    await ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }),
    await ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }),
  ]);
  const make = async (subject: string, role: "admin" | "nursing", loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return { identity, id: me!._id };
  };
  const admin = await make("admin", "admin", home);
  const nurse = await make("nurse", "nursing", home);
  const far = await make("far", "admin", other);
  const { leadId, formerId } = await t.run(async (ctx) => ({
    leadId: await ctx.db.insert("leads", { firstName: "Ruth", lastName: "Gray", stage: "moved_out", moveOutDate: "2024-03-01", locationId: home, createdBy: admin.id }),
    formerId: await ctx.db.insert("users", { tokenIdentifier: "x|old", name: "Old Staff", role: "cna", locationId: home, isActive: false, terminationDate: "2021-06-01" }),
  }));
  await t.run((ctx) => ctx.db.insert("leads", { firstName: "Still", lastName: "Here", stage: "moved_in", locationId: home, createdBy: admin.id }));
  return { admin, nurse, far, leadId, formerId };
}

describe("records archive", () => {
  it("lists only separated records, admin-only, and exports with an audit entry", async () => {
    const s = await setup();
    expect((await s.nurse.identity.query(api.recordsArchive.overview, { today: "2026-12-16" }))?.allowed).toBe(false);
    const view = await s.admin.identity.query(api.recordsArchive.overview, { today: "2026-12-16" });
    if (!view?.allowed) throw new Error("expected access");
    expect(view.residents.map((r) => [r.name, r.keepUntil, r.status])).toEqual([["Ruth Gray", "2028-03-01", "keep"]]);
    expect(view.staff.map((r) => [r.name, r.status])).toEqual([["Old Staff", "eligible"]]);

    await expect(s.nurse.identity.mutation(api.recordsArchive.exportBundle, { kind: "resident", id: s.leadId })).rejects.toThrow(/Only administrators/);
    await expect(s.far.identity.mutation(api.recordsArchive.exportBundle, { kind: "resident", id: s.leadId })).rejects.toThrow(/not found/);
    await expect(s.admin.identity.mutation(api.recordsArchive.exportBundle, { kind: "staff", id: "junk" })).rejects.toThrow(/not found/);
    const bundle = await s.admin.identity.mutation(api.recordsArchive.exportBundle, { kind: "staff", id: s.formerId });
    expect(bundle.name).toBe("Old Staff");
    expect(JSON.stringify(bundle.record)).not.toContain("x|old");
  });
});
