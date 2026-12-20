import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

async function setup(role: string) {
  const t = convexTest(schema, modules);
  const [locA, locB] = await t.run(async (ctx) => [
    await ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }),
    await ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }),
  ]);
  const rep = t.withIdentity({ subject: "rep", name: "Rita Rep" });
  await rep.mutation(api.users.updateCurrentUser, {});
  await t.run(async (ctx) => {
    const user = await ctx.db.query("users").first();
    if (!user) throw new Error("no user");
    await ctx.db.patch(user._id, { role: role as "sales", locationId: locA });
    const base = { createdBy: user._id, locationId: locA };
    await ctx.db.insert("leads", { ...base, firstName: "A1", lastName: "X", stage: "moved_in", source: "referral", moveInDate: "2026-10-20" });
    await ctx.db.insert("leads", { ...base, firstName: "A2", lastName: "X", stage: "inquiry", source: "referral" });
    await ctx.db.insert("leads", { ...base, firstName: "A3", lastName: "X", stage: "tour", source: "website" });
    await ctx.db.insert("leads", { createdBy: user._id, locationId: locB, firstName: "B1", lastName: "Y", stage: "inquiry", source: "website" });
  });
  return { t, rep, locA, locB };
}

const month = new Date().toISOString().slice(0, 7);
const today = new Date().toISOString().slice(0, 10);

describe("sales intelligence", () => {
  it("computes conversion and cost per lead by source within the user's location only", async () => {
    const { rep } = await setup("sales");
    await rep.mutation(api.salesIntel.saveSpend, { source: "referral", month, amount: 300 });
    await rep.mutation(api.salesIntel.saveSpend, { source: "website", month, amount: 500 });

    const intel = await rep.query(api.salesIntel.getSalesIntel, { months: 3, today });
    expect(intel.totals.leads).toBe(3); // location B lead excluded
    expect(intel.totals.moveIns).toBe(1);

    const referral = intel.bySource.find((s) => s.source === "referral");
    expect(referral).toMatchObject({ leads: 2, moveIns: 1, conversionRate: 50, costPerLead: 150, costPerMoveIn: 300 });
    const website = intel.bySource.find((s) => s.source === "website");
    expect(website).toMatchObject({ leads: 1, toured: 1, moveIns: 0, costPerLead: 500, costPerMoveIn: null });

    // Only active leads are scored
    expect(intel.hotLeads).toHaveLength(2);
    expect(intel.byStaff[0]).toMatchObject({ name: "Rita Rep", leads: 3, moveIns: 1, activeLeads: 2 });
  });

  it("blocks roles outside sales and marketing", async () => {
    const { rep } = await setup("nursing");
    await expect(rep.query(api.salesIntel.getSalesIntel, { months: 3, today })).rejects.toThrow(/Forbidden/);
  });

  it("rejects malformed spend entries", async () => {
    const { rep } = await setup("sales");
    await expect(rep.mutation(api.salesIntel.saveSpend, { source: "website", month: "Oct 2026", amount: 10 })).rejects.toThrow(/YYYY-MM/);
    await expect(rep.mutation(api.salesIntel.saveSpend, { source: "website", month, amount: -5 })).rejects.toThrow(/zero or more/);
  });
});
