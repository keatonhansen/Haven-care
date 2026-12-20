// Bake-off rules 2.3, 2.5 and 2.6: what the server refuses, whatever screen calls it.
import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { modules } from "./test.setup";
import { hashPin } from "./securityLogic";

type Role = "nursing" | "med_tech" | "cna" | "admin";

async function makeUser(t: ReturnType<typeof convexTest>, subject: string, role: Role, locationId: Id<"locations">, pin?: string) {
  const as = t.withIdentity({ subject, name: subject });
  await as.mutation(api.users.updateCurrentUser, {});
  const me = await as.query(api.users.getCurrentUser, {});
  if (!me) throw new Error("user not created");
  await t.run(async (ctx) => {
    await ctx.db.patch(me._id, { role, locationId, name: subject });
    if (pin) {
      const salt = `salt-${subject}`;
      await ctx.db.insert("staff_pins", { userId: me._id, pinHash: await hashPin(pin, salt), salt, failedAttempts: 0, updatedAt: new Date().toISOString() });
    }
  });
  return { as, id: me._id };
}

async function setup(allergies = "Penicillin (rash), Codeine") {
  const t = convexTest(schema, modules);
  const [here, there] = await t.run(async (ctx) => [
    await ctx.db.insert("locations", { name: "Abbington", slug: "a", isActive: true }),
    await ctx.db.insert("locations", { name: "Other", slug: "b", isActive: true }),
  ]);
  const nurse = await makeUser(t, "Nora Nurse", "nursing", here, "1234");
  const medTech = await makeUser(t, "Mike MedTech", "med_tech", here, "4321");
  const cna = await makeUser(t, "Cara CNA", "cna", here, "5555");
  const farNurse = await makeUser(t, "Fran Far", "nursing", there, "7777");
  const noPin = await makeUser(t, "Nate NoPin", "med_tech", here);
  const ids = await t.run(async (ctx) => {
    const leadId = await ctx.db.insert("leads", {
      firstName: "Margaret", lastName: "Smith", stage: "moved_in", locationId: here, createdBy: nurse.id, allergies,
    });
    const base = { leadId, route: "oral" as const, frequency: "daily", type: "scheduled" as const, timeWindows: ["morning", "evening"] };
    const lisinopril = await ctx.db.insert("medications", { ...base, name: "Lisinopril", dose: "10 mg", isActive: true, dosesRemaining: 30 });
    const oxycodone = await ctx.db.insert("medications", { ...base, name: "Oxycodone", dose: "5 mg", isActive: true, isControlled: true, dosesRemaining: 20 });
    const stopped = await ctx.db.insert("medications", { ...base, name: "Metformin", dose: "500 mg", isActive: false });
    const dated = await ctx.db.insert("medications", { ...base, name: "Cipro", dose: "250 mg", isActive: true, startDate: "2026-10-05", endDate: "2026-10-10" });
    return { leadId, lisinopril, oxycodone, stopped, dated };
  });
  return { t, nurse, medTech, cna, farNurse, noPin, here, ...ids };
}

const dose = (medicationId: Id<"medications">, leadId: Id<"leads">, extra: Record<string, unknown> = {}) => ({
  medicationId, leadId, date: "2026-10-07", timeWindow: "morning", status: "given" as const, ...extra,
});
const doses = (t: ReturnType<typeof convexTest>) => t.run((ctx) => ctx.db.query("med_administrations").collect());
const logs = (t: ReturnType<typeof convexTest>, action: string) =>
  t.run(async (ctx) => (await ctx.db.query("audit_logs").collect()).filter((l) => l.action === action));

describe("rule 2.3: no dose on a stopped order", () => {
  it("refuses a discontinued order and dates outside the order, and charts nothing", async () => {
    const s = await setup();
    await expect(s.nurse.as.mutation(api.medications.recordAdministration, dose(s.stopped, s.leadId))).rejects.toThrow(/discontinued/);
    await expect(s.nurse.as.mutation(api.medications.recordAdministration, dose(s.dated, s.leadId, { date: "2026-10-04" }))).rejects.toThrow(/doesn't start until/);
    await expect(s.nurse.as.mutation(api.medications.recordAdministration, dose(s.dated, s.leadId, { date: "2026-10-11" }))).rejects.toThrow(/ended on/);
    // Refused, held and N/A are doses too: none can be charted on a stopped order
    await expect(s.nurse.as.mutation(api.medications.recordAdministration, dose(s.stopped, s.leadId, { status: "held", note: "x" }))).rejects.toThrow(/discontinued/);
    expect(await doses(s.t)).toHaveLength(0);
    await s.nurse.as.mutation(api.medications.recordAdministration, dose(s.dated, s.leadId));
    expect(await doses(s.t)).toHaveLength(1);
  });

  it("refuses once the nurse discontinues the order", async () => {
    const s = await setup();
    await s.nurse.as.mutation(api.medications.updateMedication, { id: s.lisinopril, isActive: false });
    await expect(s.medTech.as.mutation(api.medications.recordAdministration, dose(s.lisinopril, s.leadId))).rejects.toThrow(/stopped order/);
  });
});

describe("rule 2.3: the same scheduled dose can't be charted twice", () => {
  it("refuses a second charting of the same dose without a correction reason", async () => {
    const s = await setup();
    await s.medTech.as.mutation(api.medications.recordAdministration, dose(s.lisinopril, s.leadId));
    // Same dose again, by anyone, with any status
    await expect(s.nurse.as.mutation(api.medications.recordAdministration, dose(s.lisinopril, s.leadId))).rejects.toThrow(/already charted as given/);
    await expect(s.medTech.as.mutation(api.medications.recordAdministration, dose(s.lisinopril, s.leadId, { status: "refused", refusalReason: "declined" }))).rejects.toThrow(/already charted/);
    await expect(s.medTech.as.mutation(api.medications.recordAdministration, dose(s.lisinopril, s.leadId, { correctionReason: "oops" }))).rejects.toThrow(/at least 10/);
    const [row] = await doses(s.t);
    expect(row?.status).toBe("given");
    // The supply came down once, not twice
    const med = await s.t.run((ctx) => ctx.db.get(s.lisinopril));
    expect(med?.dosesRemaining).toBe(29);
  });

  it("allows other times and days, and logs a correction with its reason", async () => {
    const s = await setup();
    await s.medTech.as.mutation(api.medications.recordAdministration, dose(s.lisinopril, s.leadId));
    await s.medTech.as.mutation(api.medications.recordAdministration, dose(s.lisinopril, s.leadId, { timeWindow: "evening" }));
    await s.medTech.as.mutation(api.medications.recordAdministration, dose(s.lisinopril, s.leadId, { date: "2026-10-08" }));
    expect(await doses(s.t)).toHaveLength(3);

    await s.nurse.as.mutation(api.medications.recordAdministration, dose(s.lisinopril, s.leadId, {
      status: "refused", refusalReason: "declined", correctionReason: "Resident spat it out, charted wrong",
    }));
    const row = (await doses(s.t)).find((d) => d.date === "2026-10-07" && d.timeWindow === "morning");
    expect(row).toMatchObject({ status: "refused", correctionReason: "Resident spat it out, charted wrong" });
    const [log] = await logs(s.t, "mar.correction");
    expect(JSON.parse(log?.after ?? "{}")).toMatchObject({ status: "refused", reason: "Resident spat it out, charted wrong" });
    expect(log?.description).toMatch(/from given to refused/);
    // Three doses given, then one corrected to refused: the supply gets that one back
    expect((await s.t.run((ctx) => ctx.db.get(s.lisinopril)))?.dosesRemaining).toBe(28);
  });
});

describe("rule 2.5: a controlled substance needs a witness", () => {
  it("refuses a given controlled dose with no witness, the giver as witness, or an ineligible witness", async () => {
    const s = await setup();
    const give = (extra: Record<string, unknown>) => s.medTech.as.mutation(api.medications.recordAdministration, dose(s.oxycodone, s.leadId, extra));
    await expect(give({})).rejects.toThrow(/Pick a witness/);
    await expect(give({ witnessId: s.medTech.id, witnessPin: "4321" })).rejects.toThrow(/different person/);
    await expect(give({ witnessId: s.cna.id, witnessPin: "5555" })).rejects.toThrow(/nurse or med tech/);
    await expect(give({ witnessId: s.farNurse.id, witnessPin: "7777" })).rejects.toThrow(/this resident's community/);
    await expect(give({ witnessId: s.noPin.id, witnessPin: "1111" })).rejects.toThrow(/set a station PIN/);
    expect(await doses(s.t)).toHaveLength(0);
  });

  it("charts nothing on a wrong witness PIN, counts the try, and locks the PIN after 5", async () => {
    const s = await setup();
    const give = (pin: string) => s.medTech.as.mutation(api.medications.recordAdministration, dose(s.oxycodone, s.leadId, { witnessId: s.nurse.id, witnessPin: pin }));
    const first = await give("0000");
    expect(first).toMatchObject({ ok: false, attemptsLeft: 4, lockedOut: false });
    expect(await doses(s.t)).toHaveLength(0);
    for (let i = 0; i < 4; i++) await give("0000");
    const pin = await s.t.run((ctx) => ctx.db.query("staff_pins").withIndex("by_user", (q) => q.eq("userId", s.nurse.id)).unique());
    expect(pin?.failedAttempts).toBe(5);
    expect(await logs(s.t, "security.pin_lockout")).toHaveLength(1);
    // Even the right PIN no longer works once locked
    expect(await give("1234")).toMatchObject({ ok: false, lockedOut: true });
    expect(await doses(s.t)).toHaveLength(0);
    expect((await s.t.run((ctx) => ctx.db.get(s.oxycodone)))?.dosesRemaining).toBe(20);
  });

  it("charts the dose with the witness on the record and in the audit log", async () => {
    const s = await setup();
    const res = await s.medTech.as.mutation(api.medications.recordAdministration, dose(s.oxycodone, s.leadId, { witnessId: s.nurse.id, witnessPin: "1234" }));
    expect(res).toEqual({ ok: true });
    const [row] = await doses(s.t);
    expect(row).toMatchObject({ status: "given", administeredBy: s.medTech.id, witnessedBy: s.nurse.id, witnessedByName: "Nora Nurse" });
    const [log] = await logs(s.t, "mar.controlled_given");
    expect(log?.description).toMatch(/witnessed by Nora Nurse/);
  });

  it("needs no witness for a refused controlled dose or a non-controlled dose", async () => {
    const s = await setup();
    await s.medTech.as.mutation(api.medications.recordAdministration, dose(s.oxycodone, s.leadId, { status: "refused", refusalReason: "declined" }));
    await s.medTech.as.mutation(api.medications.recordAdministration, dose(s.lisinopril, s.leadId));
    expect(await doses(s.t)).toHaveLength(2);
  });

  it("offers only eligible witnesses from the resident's community", async () => {
    const s = await setup();
    const options = await s.medTech.as.query(api.medications.witnessOptions, { leadId: s.leadId });
    expect(options.map((o) => [o.name, o.hasPin])).toEqual([["Nate NoPin", false], ["Nora Nurse", true]]);
    expect(await s.farNurse.as.query(api.medications.witnessOptions, { leadId: s.leadId })).toEqual([]);
  });
});

describe("rule 2.6: allergy check on new orders", () => {
  const amox = (leadId: Id<"leads">, extra: Record<string, unknown> = {}) => ({
    leadId, name: "Amoxicillin", dose: "500 mg", route: "oral" as const, frequency: "TID", type: "scheduled" as const, timeWindows: ["morning"], ...extra,
  });
  const meds = (t: ReturnType<typeof convexTest>, name: string) =>
    t.run(async (ctx) => (await ctx.db.query("medications").collect()).filter((m) => m.name === name));

  it("blocks an order that matches an allergy until a nurse overrides it with a reason", async () => {
    const s = await setup();
    await expect(s.nurse.as.mutation(api.medications.addMedication, amox(s.leadId))).rejects.toThrow(/allergic to Penicillin \(rash\) \(penicillin class\)/);
    // A med tech can chart meds but can't override an allergy
    await expect(s.medTech.as.mutation(api.medications.addMedication, amox(s.leadId, { allergyOverrideReason: "Dr. Chen aware, tolerated before" }))).rejects.toThrow(/nurse or administrator/);
    await expect(s.nurse.as.mutation(api.medications.addMedication, amox(s.leadId, { allergyOverrideReason: "ok" }))).rejects.toThrow(/at least 10/);
    expect(await meds(s.t, "Amoxicillin")).toHaveLength(0);

    await s.nurse.as.mutation(api.medications.addMedication, amox(s.leadId, { allergyOverrideReason: "Dr. Chen aware, tolerated before" }));
    expect(await meds(s.t, "Amoxicillin")).toHaveLength(1);
    const [log] = await logs(s.t, "medication.allergy_override");
    expect(log).toMatchObject({ priority: "high", leadId: s.leadId });
    expect(JSON.parse(log?.after ?? "{}")).toMatchObject({ medication: "Amoxicillin", reason: "Dr. Chen aware, tolerated before" });
  });

  it("lets non-matching drugs through and never blocks on NKDA", async () => {
    const s = await setup();
    await s.medTech.as.mutation(api.medications.addMedication, { ...amox(s.leadId), name: "Atorvastatin" });
    const n = await setup("NKDA");
    await n.medTech.as.mutation(api.medications.addMedication, amox(n.leadId));
    expect(await logs(n.t, "medication.allergy_override")).toHaveLength(0);
  });

  it("checks a renamed order the same way", async () => {
    const s = await setup();
    await expect(s.nurse.as.mutation(api.medications.updateMedication, { id: s.lisinopril, name: "Tylenol with Codeine" })).rejects.toThrow(/Codeine/);
    await s.nurse.as.mutation(api.medications.updateMedication, { id: s.lisinopril, dose: "20 mg" });
  });

  it("checks staff-entered physician orders and carries the override to delivery", async () => {
    const s = await setup();
    const order = { leadId: s.leadId, physicianName: "Dr. Chen", medicationName: "Amoxicillin", dose: "500 mg", route: "oral" as const, frequency: "TID", type: "scheduled" as const };
    await expect(s.nurse.as.mutation(api.physicianOrders.createStaffOrder, order)).rejects.toThrow(/allergic/);
    const id = await s.nurse.as.mutation(api.physicianOrders.createStaffOrder, { ...order, allergyOverrideReason: "Desensitized per allergist note" });
    await s.nurse.as.mutation(api.physicianOrders.markFilled, { id });
    // Already overridden when entered: delivery doesn't ask again
    await s.nurse.as.mutation(api.physicianOrders.markDelivered, { id, timeWindows: ["morning"] });
    expect(await meds(s.t, "Amoxicillin")).toHaveLength(1);
    expect(await logs(s.t, "medication.allergy_override")).toHaveLength(1);
  });

  it("checks a physician-portal order when it goes on the eMAR", async () => {
    const s = await setup();
    const token = await s.nurse.as.mutation(api.physicianOrders.createLink, { physicianName: "Dr. Chen" });
    await s.t.mutation(api.physicianPortal.submitOrder, {
      token, residentFirstName: "Margaret", residentLastName: "Smith", medicationName: "Augmentin 875",
      dose: "1 tab", route: "oral", frequency: "BID", type: "scheduled",
    });
    const [order] = await s.nurse.as.query(api.physicianOrders.listOrders, {});
    if (!order) throw new Error("missing order");
    await s.nurse.as.mutation(api.physicianOrders.matchResident, { id: order._id, leadId: s.leadId });
    await s.nurse.as.mutation(api.physicianOrders.markFilled, { id: order._id });
    await expect(s.nurse.as.mutation(api.physicianOrders.markDelivered, { id: order._id, timeWindows: ["morning"] })).rejects.toThrow(/allergic/);
    await s.nurse.as.mutation(api.physicianOrders.markDelivered, { id: order._id, timeWindows: ["morning"], allergyOverrideReason: "Physician called, confirmed intended" });
    expect(await meds(s.t, "Augmentin 875")).toHaveLength(1);
  });

  it("checks medications charted from an imported document, including allergies from the same document", async () => {
    const s = await setup("NKDA");
    const importId = await s.t.run(async (ctx) => {
      const storageId = await ctx.storage.store(new Blob(["x"], { type: "application/pdf" }));
      const now = new Date().toISOString();
      return ctx.db.insert("chart_imports", {
        leadId: s.leadId, locationId: s.here, storageId, fileName: "discharge.pdf", mimeType: "application/pdf", status: "reading",
        uploadedBy: s.nurse.id, uploadedByName: "Nora Nurse", uploadedAt: now, startedAt: now,
      });
    });
    await s.t.mutation(internal.chartImports.saveResult, { importId, result: { ok: true, extracted: {
      profile: { allergies: "Penicillin" }, medications: [{ name: "Amoxicillin", dose: "500 mg", route: "PO", frequency: "TID" }],
      hasPhysicianSignature: true, vitals: [],
    } } });
    const apply = (extra: Record<string, unknown>) => s.nurse.as.mutation(api.chartImports.apply, {
      id: importId, values: { allergies: "Penicillin" }, meds: [{ name: "Amoxicillin", dose: "500 mg", route: "oral" as const, frequency: "TID", type: "scheduled" as const, timeWindows: ["morning"] }],
      signedOrderConfirmed: true, ...extra,
    });
    await expect(apply({})).rejects.toThrow(/allergic to Penicillin/);
    // The whole apply rolled back, including the allergy it tried to chart
    expect((await s.t.run((ctx) => ctx.db.get(s.leadId)))?.allergies).toBe("NKDA");
    await apply({ allergyOverrideReason: "Discharge MD aware, tolerated in hospital" });
    expect(await meds(s.t, "Amoxicillin")).toHaveLength(1);
  });
});
