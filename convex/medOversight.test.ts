import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

async function setup() {
  const t = convexTest(schema, modules);
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const tech = t.withIdentity({ subject: "tech", name: "Tess Tech" });
  const nurse = t.withIdentity({ subject: "nurse", name: "Nora Nurse" });
  await tech.mutation(api.users.updateCurrentUser, {});
  await nurse.mutation(api.users.updateCurrentUser, {});
  const leadId = await t.run(async (ctx) => {
    const users = await ctx.db.query("users").collect();
    for (const u of users) {
      await ctx.db.patch(u._id, { role: u.name === "Tess Tech" ? "med_tech" : "nursing", locationId });
      // Security milestone: med and resident functions need an unlocked, MFA-verified session
      { const now = Date.now(); await ctx.db.insert("staff_sessions", { userId: u._id, startedAt: now, lastActivityAt: now, mfaVerifiedAt: now }); }
    }
    return ctx.db.insert("leads", { firstName: "Margaret", lastName: "Smith", stage: "moved_in", locationId, createdBy: users[0]._id });
  });
  return { t, tech, nurse, leadId, locationId };
}

const newMed = { name: "Lisinopril", dose: "5 mg", route: "oral" as const, frequency: "daily", type: "scheduled" as const, timeWindows: ["morning"] };

describe("nurse co-sign of medication changes", () => {
  it("queues med tech entries and lets a nurse sign them", async () => {
    const { tech, nurse, leadId } = await setup();
    const medId = await tech.mutation(api.medications.addMedication, { leadId, ...newMed });
    await tech.mutation(api.medications.updateMedication, { id: medId, dose: "10 mg" });
    await tech.mutation(api.medications.updateMedication, { id: medId, instructions: undefined }); // nothing clinical

    const list = (await nurse.query(api.medOversight.listCosigns, {}))!;
    expect(list.pending.map((p) => p.action).sort()).toEqual(["added", "changed"]);
    expect(list.pending.find((p) => p.action === "changed")?.summary).toBe("dose 5 mg → 10 mg");

    await expect(tech.mutation(api.medOversight.cosign, { ids: [list.pending[0]._id], signerName: "Tess" })).rejects.toThrow();
    await nurse.mutation(api.medOversight.cosign, { ids: list.pending.map((p) => p._id), signerName: "Nora Nurse, RN" });
    const after = (await nurse.query(api.medOversight.listCosigns, {}))!;
    expect(after.pending).toHaveLength(0);
    expect(after.signed).toHaveLength(2);
  });

  it("does not queue a nurse's own entries", async () => {
    const { nurse, leadId } = await setup();
    await nurse.mutation(api.medications.addMedication, { leadId, ...newMed });
    expect((await nurse.query(api.medOversight.listCosigns, {}))!.pending).toHaveLength(0);
  });
});

describe("discharge medication return", () => {
  it("takes the medication off the eMAR and requires a witness for controlled meds", async () => {
    const { t, tech, leadId } = await setup();
    const medId = await tech.mutation(api.medications.addMedication, { leadId, ...newMed });
    await t.run((ctx) => ctx.db.patch(medId, { isControlled: true }));
    const args = { leadId, medicationId: medId, medName: "", quantity: "12 tabs", disposition: "returned_to_pharmacy" as const, receivedBy: "Omnicare" };
    await expect(tech.mutation(api.medOversight.recordDisposition, args)).rejects.toThrow(/Witness/);
    await tech.mutation(api.medOversight.recordDisposition, { ...args, witnessName: "Sam Lee" });
    const med = await t.run((ctx) => ctx.db.get(medId));
    expect(med?.isActive).toBe(false);
  });
});

describe("fridge temperatures", () => {
  it("requires an action for out-of-range readings", async () => {
    const { tech, locationId } = await setup();
    const reading = { locationId, fridgeName: "Med room", readingAt: new Date(Date.now() - 60_000).toISOString(), tempF: 50 };
    await expect(tech.mutation(api.medOversight.recordFridgeTemp, reading)).rejects.toThrow(/Out of range/);
    const res = await tech.mutation(api.medOversight.recordFridgeTemp, { ...reading, actionTaken: "Moved insulin to backup fridge" });
    expect(res.inRange).toBe(false);
  });
});
