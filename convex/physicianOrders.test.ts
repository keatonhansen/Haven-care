import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { modules } from "./test.setup";

type Role = "nursing" | "sales" | "med_tech";

async function makeUser(t: ReturnType<typeof convexTest>, subject: string, role: Role, locationId: Id<"locations">) {
  const identity = t.withIdentity({ subject, name: subject });
  await identity.mutation(api.users.updateCurrentUser, {});
  const current = await identity.query(api.users.getCurrentUser, {});
  if (!current) throw new Error("user not created");
  await t.run(async (ctx) => {
    await ctx.db.patch(current._id, { role, locationId });
    // Security milestone: med and resident functions need an unlocked, MFA-verified session
    const now = Date.now();
    await ctx.db.insert("staff_sessions", { userId: current._id, startedAt: now, lastActivityAt: now, mfaVerifiedAt: now });
  });
  return identity;
}

async function setup() {
  const t = convexTest(schema, modules);
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const nurse = await makeUser(t, "nurse", "nursing", locationId);
  const leadId = await t.run(async (ctx) => {
    const creator = await ctx.db.query("users").first();
    if (!creator) throw new Error("no user");
    return ctx.db.insert("leads", {
      firstName: "Margaret", lastName: "Smith", stage: "moved_in", locationId, createdBy: creator._id,
    });
  });
  const token = await nurse.mutation(api.physicianOrders.createLink, { physicianName: "Dr. Chen" });
  return { t, nurse, leadId, token, locationId };
}

const ORDER = {
  residentFirstName: "Margaret", residentLastName: "Smith", medicationName: "Lisinopril",
  dose: "10 mg", route: "oral" as const, frequency: "twice daily", type: "scheduled" as const,
};

describe("physician order flow", () => {
  it("moves a portal order through matching, filling and delivery onto the eMAR", async () => {
    const { t, nurse, leadId, token, locationId } = await setup();
    const medTech = await makeUser(t, "medtech", "med_tech", locationId);

    await t.mutation(api.physicianPortal.submitOrder, { token, ...ORDER });
    const [order] = await nurse.query(api.physicianOrders.listOrders, {});
    expect(order?.status).toBe("received");
    expect(order?.physicianName).toBe("Dr. Chen");
    if (!order) throw new Error("missing order");

    // Can't fill before matching to a resident
    await expect(nurse.mutation(api.physicianOrders.markFilled, { id: order._id })).rejects.toThrow();

    await nurse.mutation(api.physicianOrders.matchResident, { id: order._id, leadId });
    await nurse.mutation(api.physicianOrders.markFilled, { id: order._id });
    await nurse.mutation(api.physicianOrders.markDelivered, { id: order._id, timeWindows: ["morning", "evening"] });

    const meds = await nurse.query(api.medications.listByResident, { leadId });
    expect(meds).toHaveLength(1);
    expect(meds[0]).toMatchObject({ name: "Lisinopril", prescriber: "Dr. Chen", isActive: true, timeWindows: ["morning", "evening"] });

    const [delivered] = await nurse.query(api.physicianOrders.listOrders, {});
    expect(delivered?.status).toBe("delivered");
    expect(delivered?.medicationId).toBe(meds[0]?._id);

    // Med techs are alerted the medication is live
    const notes = await t.run((ctx) => ctx.db.query("notifications").collect());
    expect(notes.some((n) => n.title.includes("ready for med pass"))).toBe(true);
    expect(medTech).toBeDefined();
  });

  it("rejects submissions from a turned-off link", async () => {
    const { t, nurse, token } = await setup();
    const [link] = await nurse.query(api.physicianOrders.listLinks, {});
    if (!link) throw new Error("missing link");
    await nurse.mutation(api.physicianOrders.deactivateLink, { id: link._id });

    await expect(t.mutation(api.physicianPortal.submitOrder, { token, ...ORDER })).rejects.toThrow();
    expect(await t.query(api.physicianPortal.getLink, { token })).toBeNull();
  });

  it("blocks non-clinical staff from the pharmacy queue", async () => {
    const { t, locationId } = await setup();
    const sales = await makeUser(t, "sales", "sales", locationId);
    await expect(sales.query(api.physicianOrders.listOrders, {})).rejects.toThrow();
  });
});

describe("medication refill loop", () => {
  async function deliverTrackedMed(dosesSupplied: number) {
    const s = await setup();
    await s.t.mutation(api.physicianPortal.submitOrder, { token: s.token, ...ORDER });
    const [order] = await s.nurse.query(api.physicianOrders.listOrders, {});
    if (!order) throw new Error("missing order");
    await s.nurse.mutation(api.physicianOrders.matchResident, { id: order._id, leadId: s.leadId });
    await s.nurse.mutation(api.physicianOrders.markFilled, { id: order._id });
    await s.nurse.mutation(api.physicianOrders.markDelivered, { id: order._id, timeWindows: ["morning"], dosesSupplied });
    const [med] = await s.nurse.query(api.medications.listByResident, { leadId: s.leadId });
    if (!med) throw new Error("missing med");
    return { ...s, med };
  }

  const give = (s: Awaited<ReturnType<typeof deliverTrackedMed>>, date: string) =>
    s.nurse.mutation(api.medications.recordAdministration, {
      medicationId: s.med._id, leadId: s.leadId, date, timeWindow: "morning", status: "given",
    });
  // Delivery starts the order today, so the doses are charted on later days (no charting before an order starts)

  it("counts down doses and sends a refill request to the physician at 10 left", async () => {
    const s = await deliverTrackedMed(12);
    await give(s, "2099-10-01");
    expect(await s.t.query(api.physicianPortal.listRefillRequests, { token: s.token })).toHaveLength(0);
    await give(s, "2099-10-02");

    const requests = await s.t.query(api.physicianPortal.listRefillRequests, { token: s.token });
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ medicationName: "Lisinopril", dosesRemaining: 10 });

    // Further doses don't create duplicate requests; undo restores the count
    await give(s, "2099-10-03");
    await s.nurse.mutation(api.medications.undoAdministration, {
      medicationId: s.med._id, leadId: s.leadId, date: "2099-10-03", timeWindow: "morning",
    });
    expect(await s.t.query(api.physicianPortal.listRefillRequests, { token: s.token })).toHaveLength(1);
    const [med] = await s.nurse.query(api.medications.listByResident, { leadId: s.leadId });
    expect(med?.dosesRemaining).toBe(10);
  });

  it("restarts the fill process when the physician approves, restocking the same medication", async () => {
    const s = await deliverTrackedMed(11);
    await give(s, "2099-10-01");
    const [request] = await s.t.query(api.physicianPortal.listRefillRequests, { token: s.token });
    if (!request) throw new Error("missing request");

    await s.t.mutation(api.physicianPortal.approveRefill, { token: s.token, id: request._id });
    await expect(s.t.mutation(api.physicianPortal.approveRefill, { token: s.token, id: request._id })).rejects.toThrow();

    const refillOrder = (await s.nurse.query(api.physicianOrders.listOrders, {})).find((o) => o.status === "processing");
    expect(refillOrder?.refillOfMedicationId).toBe(s.med._id);
    if (!refillOrder) throw new Error("missing refill order");

    await s.nurse.mutation(api.physicianOrders.markFilled, { id: refillOrder._id });
    await s.nurse.mutation(api.physicianOrders.markDelivered, { id: refillOrder._id, timeWindows: [], dosesSupplied: 30 });

    const meds = await s.nurse.query(api.medications.listByResident, { leadId: s.leadId });
    expect(meds).toHaveLength(1);
    expect(meds[0]?.dosesRemaining).toBe(40);
    expect(meds[0]?.openRefillRequestId).toBeUndefined();
  });

  it("does not track supply when no dose count was entered", async () => {
    const s = await setup();
    await s.t.mutation(api.physicianPortal.submitOrder, { token: s.token, ...ORDER });
    const [order] = await s.nurse.query(api.physicianOrders.listOrders, {});
    if (!order) throw new Error("missing order");
    await s.nurse.mutation(api.physicianOrders.matchResident, { id: order._id, leadId: s.leadId });
    await s.nurse.mutation(api.physicianOrders.markFilled, { id: order._id });
    await s.nurse.mutation(api.physicianOrders.markDelivered, { id: order._id, timeWindows: ["morning"] });
    const [med] = await s.nurse.query(api.medications.listByResident, { leadId: s.leadId });
    if (!med) throw new Error("missing med");
    await s.nurse.mutation(api.medications.recordAdministration, {
      medicationId: med._id, leadId: s.leadId, date: "2099-10-01", timeWindow: "morning", status: "given",
    });
    expect(await s.nurse.query(api.refills.listRequests, {})).toHaveLength(0);
  });
});
