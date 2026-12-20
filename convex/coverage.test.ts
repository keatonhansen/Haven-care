import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { modules } from "./test.setup";

const MONDAY = "2026-10-26";

async function setup(location: { facilityType?: "type_i" | "type_ii"; hasSecureUnit?: boolean } = {}) {
  const t = convexTest(schema, modules);
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "St. George", slug: "sg", isActive: true, ...location }));
  const admin = t.withIdentity({ subject: "admin", name: "Ann Admin" });
  await admin.mutation(api.users.updateCurrentUser, {});
  const adminId = await t.run(async (ctx) => {
    const u = (await ctx.db.query("users").first())!;
    await ctx.db.patch(u._id, { role: "admin", locationId });
    return u._id;
  });
  const addStaff = (name: string, role: "cna" | "housekeeper", cprExpiry?: string) =>
    t.run(async (ctx) => {
      const id = await ctx.db.insert("users", { tokenIdentifier: name, name, role, locationId, hireDate: "2025-01-01" });
      if (cprExpiry) await ctx.db.insert("staff_certifications", { userId: id, type: "cpr_first_aid", expiryDate: cprExpiry, status: "current", updatedBy: id });
      return id;
    });
  return { t, admin, adminId, locationId, addStaff };
}

/** Schedule 24-hour coverage for every day of the test week. */
async function coverWeek(admin: ReturnType<ReturnType<typeof convexTest>["withIdentity"]>, userId: Id<"users">, secureUnit = false) {
  for (let i = -1; i < 7; i++) {
    const date = new Date(Date.parse(`${MONDAY}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10);
    await admin.mutation(api.staffShifts.create, { userId, date, startTime: "00:00", endTime: "00:00", secureUnit });
  }
}

describe("shift coverage", () => {
  it("flags missing CNA and CPR coverage, then clears when covered", async () => {
    const { admin, addStaff } = await setup();
    const empty = await admin.query(api.coverage.forWeek, { weekStart: MONDAY });
    expect(empty?.rules).toEqual(["cna", "cpr"]);
    expect(empty?.days[0].gaps.cna).toEqual([{ start: "00:00", end: "24:00" }]);

    const cna = await addStaff("Carla CNA", "cna", "2027-01-01");
    await coverWeek(admin, cna);
    const covered = await admin.query(api.coverage.forWeek, { weekStart: MONDAY });
    expect(covered?.days.every((d) => d.gaps.cna.length === 0 && d.gaps.cpr.length === 0)).toBe(true);
  });

  it("doesn't count expired CPR or staff after their last day", async () => {
    const { admin, addStaff } = await setup({ facilityType: "type_i" });
    const expired = await addStaff("Hal", "housekeeper", "2026-10-01");
    await coverWeek(admin, expired);
    const r = await admin.query(api.coverage.forWeek, { weekStart: MONDAY });
    expect(r?.days[0].gaps.cpr.length).toBeGreaterThan(0);
    expect(r?.days[0].gaps.cna).toEqual([]); // Type I has no CNA rule

    const cna = await addStaff("Cora", "cna", "2027-01-01");
    await coverWeek(admin, cna);
    await admin.mutation(api.staffSeparation.separate, { userId: cna, terminationDate: "2026-10-28", reason: "resigned" });
    const after = await admin.query(api.coverage.forWeek, { weekStart: MONDAY });
    expect(after?.days[1].gaps.cpr).toEqual([]);       // Tuesday, still employed
    expect(after?.days[4].gaps.cpr.length).toBeGreaterThan(0); // Friday, gone
  });

  it("checks the memory care unit when the community has one", async () => {
    const { admin, addStaff } = await setup({ hasSecureUnit: true });
    const cna = await addStaff("Mia", "cna", "2027-01-01");
    await coverWeek(admin, cna);
    const r = await admin.query(api.coverage.forWeek, { weekStart: MONDAY });
    expect(r?.days[0].gaps.secure.length).toBeGreaterThan(0);
  });
});

describe("separation", () => {
  it("records the last day and reason, and can be undone", async () => {
    const { t, admin, adminId, addStaff } = await setup();
    const id = await addStaff("Lee", "housekeeper");
    await expect(admin.mutation(api.staffSeparation.separate, { userId: id, terminationDate: "2026-10-20", reason: "other" })).rejects.toThrow(/Describe/);
    await expect(admin.mutation(api.staffSeparation.separate, { userId: adminId, terminationDate: "2026-10-20", reason: "resigned" })).rejects.toThrow(/your own/);
    await admin.mutation(api.staffSeparation.separate, { userId: id, terminationDate: "2026-10-20", reason: "resigned", details: "Moved" });
    let u = await t.run((ctx) => ctx.db.get(id));
    expect(u).toMatchObject({ isActive: false, terminationDate: "2026-10-20", terminationReason: "Resigned: Moved" });
    await admin.mutation(api.staffSeparation.reinstate, { userId: id });
    u = await t.run((ctx) => ctx.db.get(id));
    expect(u?.isActive).toBe(true);
    expect(u?.terminationDate).toBeUndefined();
  });
});
