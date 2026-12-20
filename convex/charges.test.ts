import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel.d.ts";

async function setup() {
  const t = convexTest(schema, modules);
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const billing = t.withIdentity({ subject: "billing", name: "Bea Billing" });
  const cna = t.withIdentity({ subject: "cna", name: "Cal CNA" });
  const sales = t.withIdentity({ subject: "sales", name: "Sal Sales" });
  for (const u of [billing, cna, sales]) await u.mutation(api.users.updateCurrentUser, {});
  const leadId = await t.run(async (ctx) => {
    const users = await ctx.db.query("users").collect();
    const roles: Record<string, "billing" | "cna" | "sales"> = { "Bea Billing": "billing", "Cal CNA": "cna", "Sal Sales": "sales" };
    for (const u of users) await ctx.db.patch(u._id, { role: roles[u.name ?? ""], locationId });
    return ctx.db.insert("leads", { firstName: "Margaret", lastName: "Smith", stage: "moved_in", locationId, createdBy: users[0]._id });
  });
  await billing.mutation(api.charges.seedDefaults, { locationId });
  const list = await cna.query(api.charges.listItems, {});
  const briefs = list!.items.find((i) => i.name === "Briefs")!;
  return { t, billing, cna, sales, leadId, locationId, briefsId: briefs._id as Id<"charge_items">, briefsPrice: briefs.priceCents };
}

describe("resident charges", () => {
  it("lets care staff post from the price list at list price", async () => {
    const { cna, leadId, briefsId, briefsPrice } = await setup();
    // A price override from non-billing staff is ignored
    await cna.mutation(api.charges.postCharge, { leadId, itemId: briefsId, quantity: 2, serviceDate: "2026-10-20", unitPriceCents: 1 });
    const data = await cna.query(api.charges.listForResident, { leadId });
    expect(data!.unbilled[0]).toMatchObject({ description: "Briefs", amountCents: briefsPrice * 2, postedByName: "Cal CNA" });
    expect(data!.canManage).toBe(false);
    await expect(cna.mutation(api.charges.postCharge, { leadId, description: "Gift", unitPriceCents: 100, quantity: 1, serviceDate: "2026-10-20" }))
      .rejects.toThrow(/price list/);
  });

  it("keeps sales out", async () => {
    const { sales, leadId, briefsId } = await setup();
    expect(await sales.query(api.charges.listForResident, { leadId })).toBeNull();
    await expect(sales.mutation(api.charges.postCharge, { leadId, itemId: briefsId, quantity: 1, serviceDate: "2026-10-20" })).rejects.toThrow(/permission/);
  });

  it("pulls unbilled charges into an invoice and releases them when it's voided", async () => {
    const { t, billing, cna, leadId, briefsId } = await setup();
    await cna.mutation(api.charges.postCharge, { leadId, itemId: briefsId, quantity: 1, serviceDate: "2026-10-20" });
    await billing.mutation(api.charges.postCharge, { leadId, description: "Carpet cleaning", category: "maintenance", unitPriceCents: 4550, quantity: 1, serviceDate: "2026-10-21" });
    await cna.mutation(api.charges.postCharge, { leadId, itemId: briefsId, quantity: 1, serviceDate: "2026-11-02" }); // next period

    const preview = await billing.query(api.charges.previewForPeriod, { leadId, periodEnd: "2026-10-31" });
    expect(preview).toEqual({ count: 2, totalCents: 2000 + 4550 });

    const invoiceId = await billing.mutation(api.billing.createInvoice, {
      leadId, periodStart: "2026-10-01", periodEnd: "2026-10-31", roomCharge: 3500, careCharge: 1200, includeCharges: true,
    });
    let inv = await t.run((ctx) => ctx.db.get(invoiceId));
    expect(inv).toMatchObject({ extrasCharge: 65.5, totalAmount: 4765.5 });
    expect((await billing.query(api.charges.listForResident, { leadId }))!.unbilled).toHaveLength(1);

    await billing.mutation(api.billing.updateInvoiceStatus, { id: invoiceId, status: "void" });
    inv = await t.run((ctx) => ctx.db.get(invoiceId));
    expect(inv).toMatchObject({ totalAmount: 4700, status: "void" });
    expect((await billing.query(api.charges.listForResident, { leadId }))!.unbilled).toHaveLength(3);
  });

  it("keeps one-time fees billing-only", async () => {
    const { billing, cna, leadId } = await setup();
    const all = await billing.query(api.charges.listItems, {});
    const moveIn = all!.items.find((i) => i.name === "Move-in fee")!;
    expect(moveIn.priceCents).toBe(250000);
    const cnaList = await cna.query(api.charges.listItems, {});
    expect(cnaList!.items.some((i) => i.category === "fees")).toBe(false);
    await expect(cna.mutation(api.charges.postCharge, { leadId, itemId: moveIn._id, quantity: 1, serviceDate: "2026-10-20" })).rejects.toThrow(/billing office/);
    await billing.mutation(api.charges.postCharge, { leadId, itemId: moveIn._id, quantity: 1, serviceDate: "2026-10-20" });
  });

  it("loads the rate card once and keeps it to billing", async () => {
    const { billing, cna, locationId } = await setup();
    await billing.mutation(api.rateCard.seedDefaults, { locationId });
    const card = await billing.query(api.rateCard.list, {});
    expect(card!.rows[0]).toMatchObject({ name: "Studio", minCents: 410000, maxCents: 440000 });
    await expect(billing.mutation(api.rateCard.seedDefaults, { locationId })).rejects.toThrow(/already/);
    expect(await cna.query(api.rateCard.list, {})).toBeNull();
    await expect(billing.mutation(api.rateCard.save, { locationId, group: "addon", name: "Bad", minCents: 500, maxCents: 100 })).rejects.toThrow(/range/);
  });

  it("only billing can void, and needs a reason", async () => {
    const { billing, cna, leadId, briefsId } = await setup();
    const id = await cna.mutation(api.charges.postCharge, { leadId, itemId: briefsId, quantity: 1, serviceDate: "2026-10-20" });
    await expect(cna.mutation(api.charges.voidCharge, { id, reason: "oops" })).rejects.toThrow(/permission/);
    await expect(billing.mutation(api.charges.voidCharge, { id, reason: " " })).rejects.toThrow(/reason/);
    await billing.mutation(api.charges.voidCharge, { id, reason: "Wrong resident" });
    const data = await billing.query(api.charges.listForResident, { leadId });
    expect(data!.unbilled).toHaveLength(0);
    expect(data!.history[0]).toMatchObject({ status: "void", voidReason: "Wrong resident" });
  });
});
