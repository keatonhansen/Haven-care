import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { doseKey, drugKey, mapPharmacyRecord, missingColumns, normalizeName, reconcile } from "./pharmacyLinkLogic";

describe("pharmacy med list logic", () => {
  it("normalizes names, drugs and strengths", () => {
    expect(normalizeName("Smith,  Jane")).toBe("jane smith");
    expect(drugKey("Metoprolol Tartrate 25 MG Tab")).toBe("metoprolol");
    expect(doseKey("10 mg")).toBe(doseKey("10MG"));
    expect(doseKey("one tab")).toBe("");
  });

  it("maps common column names and reports missing ones", () => {
    expect(missingColumns(["drug name", "patient name"])).toEqual([]);
    expect(missingColumns(["first name", "last name", "medication"])).toEqual([]);
    expect(missingColumns(["patient name"])).toEqual(["Medication or Drug"]);
    expect(mapPharmacyRecord({ "first name": "Jane", "last name": "Doe", drug: "Lisinopril", strength: "10mg" }, 3))
      .toEqual({ record: 3, patientId: "", name: "Jane Doe", medication: "Lisinopril", dose: "10mg" });
    expect(mapPharmacyRecord({ "patient name": "Jane" }, 1)).toBeNull();
  });

  it("finds missing, extra and different-strength medications", () => {
    const residents = [
      { leadId: "a", name: "Jane Doe", patientId: "P1", meds: [{ name: "Lisinopril", dose: "10 mg" }, { name: "Aspirin", dose: "81 mg" }] },
      { leadId: "b", name: "Bo Lee", patientId: "", meds: [{ name: "Metformin", dose: "500 mg" }] },
      { leadId: "c", name: "Al Wu", patientId: "", meds: [{ name: "Warfarin", dose: "5 mg" }] },
    ];
    const res = reconcile([
      { record: 1, patientId: "p1", name: "", medication: "Lisinopril 20 MG Tab", dose: "20mg" },
      { record: 2, patientId: "", name: "Doe, Jane", medication: "Donepezil", dose: "5mg" },
      { record: 3, patientId: "", name: "Bo Lee", medication: "Metformin HCl", dose: "500MG" },
      { record: 4, patientId: "", name: "Nobody Here", medication: "Tylenol", dose: "" },
    ], residents);
    expect(res.matchedRows).toBe(3);
    expect(res.unmatched.map((u) => u.record)).toEqual([4]);
    expect(res.notOnList).toBe(1); // Al Wu isn't on the list, so he isn't flagged
    expect(res.residents).toHaveLength(1);
    const [jane] = res.residents;
    expect(jane.notOnEmar.map((m) => m.medication)).toEqual(["Donepezil"]);
    expect(jane.notAtPharmacy.map((m) => m.medication)).toEqual(["Aspirin"]);
    expect(jane.doseDiffers).toEqual([{ medication: "Lisinopril", emarDose: "10 mg", pharmacyDose: "20mg" }]);
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const a = await t.run((ctx) => ctx.db.insert("locations", { name: "St. George", slug: "a", isActive: true }));
  const b = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, role: "nursing" | "cna", loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return { identity, id: me!._id };
  };
  const nurse = await make("nurse", "nursing", a);
  const cna = await make("cna", "cna", a);
  const lead = await t.run((ctx) => ctx.db.insert("leads", { firstName: "Jane", lastName: "Doe", stage: "moved_in", locationId: a, dateOfBirth: "1940-02-03", createdBy: nurse.id }));
  const lead2 = await t.run((ctx) => ctx.db.insert("leads", { firstName: "Bo", lastName: "Lee", stage: "moved_in", locationId: a, createdBy: nurse.id }));
  const otherLead = await t.run((ctx) => ctx.db.insert("leads", { firstName: "X", lastName: "Y", stage: "moved_in", locationId: b, createdBy: nurse.id }));
  const order = (leadId: Id<"leads">, locationId: Id<"locations">) => ({
    source: "staff" as const, physicianName: "Dr. Ray", residentFirstName: "J", residentLastName: "D", leadId, locationId,
    medicationName: "Lisinopril", dose: "10 mg", route: "oral" as const, frequency: "Daily", type: "scheduled" as const,
    status: "processing" as const, submittedAt: "2026-11-01T10:00:00Z",
  });
  const orderId = await t.run((ctx) => ctx.db.insert("physician_orders", order(lead, a)));
  await t.run((ctx) => ctx.db.insert("physician_orders", order(otherLead, b)));
  await t.run((ctx) => ctx.db.insert("medications", { leadId: lead, name: "Lisinopril", dose: "10 mg", route: "oral", frequency: "Daily", type: "scheduled", timeWindows: ["morning"], isActive: true }));
  return { a, b, nurse: nurse.identity, cna: cna.identity, lead, lead2, otherLead, orderId };
}

describe("pharmacy connection", () => {
  it("builds an order sheet once per order, scoped to the community, and logs it", async () => {
    const t = convexTest(schema, modules);
    const { nurse, cna, b, lead, otherLead, orderId, lead2 } = await setup(t);

    expect(await cna.query(api.pharmacyLink.setup, {})).toBeNull();
    await expect(cna.mutation(api.pharmacyLink.exportOrders, { includeSent: false })).rejects.toThrow(/pharmacy orders/);
    await expect(nurse.mutation(api.pharmacyLink.exportOrders, { locationId: b, includeSent: false })).rejects.toThrow(/access|isn't in your community/);

    await nurse.mutation(api.pharmacyLink.setPatientId, { leadId: lead, externalId: "RX-9" });
    await expect(nurse.mutation(api.pharmacyLink.setPatientId, { leadId: otherLead, externalId: "Z" })).rejects.toThrow(/not found|isn't in your community/);
    expect((await nurse.query(api.pharmacyLink.setup, {}))!.unsentOrders).toBe(1);

    const first = await nurse.mutation(api.pharmacyLink.exportOrders, { includeSent: false });
    expect(first.count).toBe(1);
    expect(first.missingIds).toBe(0);
    expect(first.rows[0]).toMatchObject({ "Pharmacy Patient ID": "RX-9", Resident: "Jane Doe", "Date of Birth": "1940-02-03", "New or Refill": "New" });
    expect((await nurse.mutation(api.pharmacyLink.exportOrders, { includeSent: false })).count).toBe(0);
    expect((await nurse.mutation(api.pharmacyLink.exportOrders, { includeSent: true })).count).toBe(1);

    // Re-matching to a different resident puts the order back on the next sheet
    await nurse.mutation(api.physicianOrders.matchResident, { id: orderId, leadId: lead2 });
    const again = await nurse.mutation(api.pharmacyLink.exportOrders, { includeSent: false });
    expect(again.count).toBe(1);
    expect(again.missingIds).toBe(1);

    const events = await t.run((ctx) => ctx.db.query("integration_events").collect());
    expect(events.every((e) => e.system === "pharmacy")).toBe(true);
    expect(events).toHaveLength(3);
  });

  it("checks a med list against the eMAR", async () => {
    const t = convexTest(schema, modules);
    const { nurse, cna } = await setup(t);
    const rows = [
      { record: 1, patientId: "", name: "Jane Doe", medication: "Lisinopril", dose: "20 mg" },
      { record: 2, patientId: "", name: "Bo Lee", medication: "Aspirin", dose: "81 mg" },
      { record: 3, patientId: "", name: "X Y", medication: "Aspirin", dose: "81 mg" }, // other community: not matched
    ];
    await expect(cna.mutation(api.pharmacyLink.checkMedList, { rows })).rejects.toThrow();
    await expect(nurse.mutation(api.pharmacyLink.checkMedList, { rows: [] })).rejects.toThrow(/no medication/);
    const res = await nurse.mutation(api.pharmacyLink.checkMedList, { rows });
    expect(res.differences).toBe(2);
    expect(res.unmatched).toHaveLength(1);
    expect(res.residents.map((r) => r.name)).toEqual(["Bo Lee", "Jane Doe"]);
  });
});
