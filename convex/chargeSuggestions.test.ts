import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

async function setup() {
  const t = convexTest(schema, modules);
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const billing = t.withIdentity({ subject: "billing", name: "Bea Billing" });
  const cna = t.withIdentity({ subject: "cna", name: "Cal CNA" });
  for (const u of [billing, cna]) await u.mutation(api.users.updateCurrentUser, {});
  const { leadId, cnaId } = await t.run(async (ctx) => {
    const users = await ctx.db.query("users").collect();
    for (const u of users) await ctx.db.patch(u._id, { role: u.name === "Bea Billing" ? "billing" : "cna", locationId });
    const leadId = await ctx.db.insert("leads", { firstName: "Margaret", lastName: "Smith", stage: "moved_in", locationId, unitNumber: "A1", createdBy: users[0]._id });
    return { leadId, cnaId: users.find((u) => u.name === "Cal CNA")!._id };
  });
  await billing.mutation(api.charges.seedDefaults, { locationId });
  return { t, billing, cna, leadId, locationId, cnaId };
}

async function newRide(s: Awaited<ReturnType<typeof setup>>) {
  return s.t.run((ctx) => ctx.db.insert("rides", {
    leadId: s.leadId, locationId: s.locationId, residentName: "Margaret Smith", pickupTime: "2026-10-20T16:00:00.000Z",
    destination: "Dr. Lee", purpose: "medical", escortNeeded: false, wheelchairVan: false, status: "arrived", createdBy: s.cnaId,
  }));
}

async function newTray(s: Awaited<ReturnType<typeof setup>>, guestMeals?: number) {
  return s.cna.mutation(api.dining.createOrder, {
    leadId: s.leadId, residentName: "Margaret Smith", meal: "Dinner", entree: "Pot roast", sides: [], price: 6.5, guestMeals,
  });
}

describe("suggested charges", () => {
  it("suggests one medical transport charge when a ride returns", async () => {
    const s = await setup();
    const rideId = await newRide(s);
    await s.cna.mutation(api.rides.advanceStatus, { id: rideId });
    const list = await s.billing.query(api.chargeSuggestions.listPending, {});
    expect(list!.rows).toHaveLength(1);
    expect(list!.rows[0]).toMatchObject({
      description: "Medical appointment transport", unitPriceCents: 3500, serviceDate: "2026-10-20", residentName: "Margaret Smith", unitNumber: "A1",
    });
  });

  it("suggests the tray at its own price plus guest meals, once", async () => {
    const s = await setup();
    const orderId = await newTray(s, 2);
    await s.cna.mutation(api.dining.updateOrderStatus, { id: orderId, status: "delivered" });
    await s.cna.mutation(api.dining.updateOrderStatus, { id: orderId, status: "ready" });
    await s.cna.mutation(api.dining.updateOrderStatus, { id: orderId, status: "delivered" });
    const rows = (await s.billing.query(api.chargeSuggestions.listPending, {}))!.rows;
    expect(rows.map((r) => [r.description, r.quantity, r.unitPriceCents]).sort()).toEqual([
      ["Guest meal", 2, 1200],
      ["Meal tray delivery", 1, 650],
    ]);
  });

  it("withdraws pending suggestions when the order is deleted", async () => {
    const s = await setup();
    const orderId = await newTray(s, 1);
    await s.cna.mutation(api.dining.updateOrderStatus, { id: orderId, status: "delivered" });
    await s.cna.mutation(api.dining.deleteOrder, { id: orderId });
    expect((await s.billing.query(api.chargeSuggestions.listPending, {}))!.rows).toHaveLength(0);
  });

  it("posts a resident charge on confirm, with billing's edits", async () => {
    const s = await setup();
    await s.cna.mutation(api.rides.advanceStatus, { id: await newRide(s) });
    const [row] = (await s.billing.query(api.chargeSuggestions.listPending, {}))!.rows;
    await s.billing.mutation(api.chargeSuggestions.confirm, { id: row._id, unitPriceCents: 3000 });
    const charges = await s.billing.query(api.charges.listForResident, { leadId: s.leadId });
    expect(charges!.unbilled[0]).toMatchObject({ description: "Medical appointment transport", amountCents: 3000, postedByName: "Bea Billing" });
    expect((await s.billing.query(api.chargeSuggestions.listPending, {}))!.rows).toHaveLength(0);
    await expect(s.billing.mutation(api.chargeSuggestions.confirm, { id: row._id })).rejects.toThrow(/already handled/);
  });

  it("skips without billing and keeps non-billing staff out", async () => {
    const s = await setup();
    await s.cna.mutation(api.rides.advanceStatus, { id: await newRide(s) });
    expect(await s.cna.query(api.chargeSuggestions.listPending, {})).toBeNull();
    const [row] = (await s.billing.query(api.chargeSuggestions.listPending, {}))!.rows;
    await expect(s.cna.mutation(api.chargeSuggestions.confirm, { id: row._id })).rejects.toThrow(/billing office/);
    await s.billing.mutation(api.chargeSuggestions.skip, { id: row._id, reason: "Included" });
    const charges = await s.billing.query(api.charges.listForResident, { leadId: s.leadId });
    expect(charges!.unbilled).toHaveLength(0);
    expect(await s.t.run((ctx) => ctx.db.get(row._id))).toMatchObject({ status: "skipped", skipReason: "Included" });
  });

  it("suggests a work order only when marked billable, using its cost", async () => {
    const s = await setup();
    const mk = (cost?: number) => s.t.run((ctx) => ctx.db.insert("work_orders", {
      leadId: s.leadId, locationId: s.locationId, orderType: "tv_mount", priority: "normal", description: "Mount 55in TV",
      status: "open", createdBy: s.cnaId, cost,
    }));
    const a = await mk(90);
    const b = await mk();
    await s.cna.mutation(api.workOrders.updateStatus, { id: a, status: "completed", billResident: true });
    await s.cna.mutation(api.workOrders.updateStatus, { id: b, status: "completed" });
    const rows = (await s.billing.query(api.chargeSuggestions.listPending, {}))!.rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ description: "TV mount installation", unitPriceCents: 9000 });
  });
});
