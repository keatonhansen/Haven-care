import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

type Role = "admin" | "cna" | "nursing" | "sales" | "corporate";
const TODAY = "2026-11-10";

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const locationId = await ctx.db.insert("locations", { name: "A", slug: "a", isActive: true });
    const otherId = await ctx.db.insert("locations", { name: "B", slug: "b", isActive: true });
    const creator = await ctx.db.insert("users", { tokenIdentifier: "seed" });
    const leadId = await ctx.db.insert("leads", { firstName: "Ruth", lastName: "Hale", stage: "moved_in", locationId, unitNumber: "104", createdBy: creator });
    const otherLead = await ctx.db.insert("leads", { firstName: "Bo", lastName: "Lee", stage: "moved_in", locationId: otherId, createdBy: creator });
    return { locationId, otherId, leadId, otherLead };
  });
  const as = async (role: Role, locationId = ids.locationId) => {
    const user = t.withIdentity({ subject: `u-${role}`, name: `The ${role}` });
    await user.mutation(api.users.updateCurrentUser, {});
    await t.run(async (ctx) => {
      const u = await ctx.db.query("users").withIndex("by_token", (q) => q.eq("tokenIdentifier", `https://convex.test|u-${role}`)).unique();
      await ctx.db.patch(u!._id, { role, locationId: role === "corporate" ? undefined : locationId });
    });
    return user;
  };
  return { t, as, ...ids };
}

const fields = {
  infectionType: "influenza" as const, onsetDate: "2026-11-09", symptoms: "Fever, cough",
  isolation: true, isolationType: "droplet" as const, physicianNotified: true, familyNotified: false, today: TODAY,
};

describe("infection control", () => {
  it("logs a resident case with name and apartment from the record", async () => {
    const { as, leadId } = await setup();
    const cna = await as("cna");
    await cna.mutation(api.infectionControl.create, { ...fields, personType: "resident", leadId });
    const data = await cna.query(api.infectionControl.overview, { today: TODAY });
    expect(data?.active).toHaveLength(1);
    expect(data?.active[0]).toMatchObject({ personName: "Ruth Hale", unitNumber: "104", reportedByName: "The cna" });
    expect(data?.isolatedCount).toBe(1);
  });

  it("rejects a resident from another community", async () => {
    const { as, otherLead } = await setup();
    const nurse = await as("nursing");
    await expect(nurse.mutation(api.infectionControl.create, { ...fields, personType: "resident", leadId: otherLead }))
      .rejects.toThrow(/isn't at this community|isn't in your community/);
  });

  it("keeps non-clinical roles out", async () => {
    const { as } = await setup();
    const sales = await as("sales");
    expect(await sales.query(api.infectionControl.overview, { today: TODAY })).toBeNull();
    await expect(sales.mutation(api.infectionControl.create, { ...fields, personType: "staff", staffName: "Kim" }))
      .rejects.toThrow(/clinical staff/);
  });

  it("flags an outbreak and ends isolation on resolve", async () => {
    const { as } = await setup();
    const nurse = await as("nursing");
    const id = await nurse.mutation(api.infectionControl.create, { ...fields, personType: "staff", staffName: "Kim" });
    await nurse.mutation(api.infectionControl.create, { ...fields, personType: "staff", staffName: "Lou", onsetDate: "2026-11-06" });
    const data = await nurse.query(api.infectionControl.overview, { today: TODAY });
    expect(data?.outbreaks[0]).toMatchObject({ infectionType: "influenza", count: 2 });

    await nurse.mutation(api.infectionControl.resolve, { caseId: id, resolvedDate: TODAY, today: TODAY });
    await expect(nurse.mutation(api.infectionControl.resolve, { caseId: id, resolvedDate: TODAY, today: TODAY })).rejects.toThrow(/already resolved/);
    const after = await nurse.query(api.infectionControl.overview, { today: TODAY });
    expect(after?.active).toHaveLength(1);
    const report = await nurse.query(api.infectionControl.monthly, { month: "2026-11" });
    expect(report?.summary).toMatchObject({ total: 2, staff: 2, isolated: 1, stillActive: 1 });
  });

  it("lets only nurses and leadership delete, and blocks other communities", async () => {
    const { as, otherId } = await setup();
    const cna = await as("cna");
    const id = await cna.mutation(api.infectionControl.create, { ...fields, personType: "staff", staffName: "Kim" });
    await expect(cna.mutation(api.infectionControl.remove, { caseId: id })).rejects.toThrow(/Only nurses/);
    const outsider = await as("admin", otherId);
    await expect(outsider.mutation(api.infectionControl.remove, { caseId: id })).rejects.toThrow(/Choose a community|isn't in your community/);
    const nurse = await as("nursing");
    await nurse.mutation(api.infectionControl.remove, { caseId: id });
    expect((await nurse.query(api.infectionControl.overview, { today: TODAY }))?.active).toHaveLength(0);
  });
});
