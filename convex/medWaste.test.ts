import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { destructionMissing, monthsBack, secondWitnessMissing } from "./medWasteLogic";

describe("destruction rules", () => {
  const base = { medName: "Lisinopril 10 mg", quantity: "12 tabs", witnessName: "Maria", destroyedByName: "Tess", isControlled: false, witnessIsLicensed: false };
  it("needs a separate witness and a licensed one for controlled meds", () => {
    expect(destructionMissing(base)).toEqual([]);
    expect(destructionMissing({ ...base, witnessName: " tess " })).toEqual(["A different witness"]);
    expect(destructionMissing({ ...base, isControlled: true })).toEqual(["Licensed witness for a controlled substance"]);
    expect(destructionMissing({ ...base, isControlled: true, witnessIsLicensed: true })).toEqual([]);
  });
  it("requires a second, different witness", () => {
    const d = { witnessName: "Maria", destroyedByName: "Tess" };
    expect(secondWitnessMissing(d)).toEqual(["Second witness"]);
    expect(secondWitnessMissing({ ...d, secondWitnessName: "maria " })).toEqual(["A different second witness"]);
    expect(secondWitnessMissing({ ...d, secondWitnessName: "Tess" })).toEqual(["A different second witness"]);
    expect(secondWitnessMissing({ ...d, secondWitnessName: "Sam" })).toEqual([]);
  });
  it("lists months newest first across a year boundary", () => {
    expect(monthsBack("2027-01-10", 3)).toEqual(["2027-01", "2026-12", "2026-11"]);
  });
});

async function setup() {
  const t = convexTest(schema, modules);
  const [home, other] = await t.run(async (ctx) => [
    await ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }),
    await ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }),
  ]);
  const people = [["tech", "Tess Tech", "med_tech", home], ["nurse", "Nora Nurse", "nursing", home], ["chef", "Carl Chef", "dining", home], ["far", "Fay Far", "nursing", other]] as const;
  const ids = [];
  for (const [subject, name, role, loc] of people) {
    const id = t.withIdentity({ subject, name });
    await id.mutation(api.users.updateCurrentUser, {});
    ids.push(id);
    await t.run(async (ctx) => {
      const u = (await ctx.db.query("users").collect()).find((x) => x.name === name)!;
      await ctx.db.patch(u._id, { role, locationId: loc });
    });
  }
  const leadId = await t.run(async (ctx) => {
    const u = (await ctx.db.query("users").first())!;
    return ctx.db.insert("leads", { firstName: "Margaret", lastName: "Smith", stage: "moved_in", locationId: home, createdBy: u._id });
  });
  const [tech, nurse, chef, far] = ids;
  return { t, tech, nurse, chef, far, leadId };
}

const entry = { medName: "Lorazepam 0.5 mg", quantity: "6 tabs", isControlled: true, reason: "discontinued", method: "drug_disposal_kit", destroyedOn: "2026-11-20", witnessName: "Nora Nurse", secondWitnessName: "Sam Lee" } as const;

describe("medical waste", () => {
  it("records witnessed destructions only for the resident's community", async () => {
    const s = await setup();
    await expect(s.tech.mutation(api.medWaste.recordDestruction, { ...entry, leadId: s.leadId, witnessTitle: "Med Tech" })).rejects.toThrow(/Licensed witness/);
    await expect(s.tech.mutation(api.medWaste.recordDestruction, { ...entry, leadId: s.leadId, witnessName: "tess tech", witnessTitle: "RN" })).rejects.toThrow(/different witness/);
    await expect(s.chef.mutation(api.medWaste.recordDestruction, { ...entry, witnessTitle: "RN" })).rejects.toThrow(/med-passing/);
    await expect(s.far.mutation(api.medWaste.recordDestruction, { ...entry, leadId: s.leadId, witnessTitle: "RN" })).rejects.toThrow(/another community|access|isn't in your community/);
    await expect(s.tech.mutation(api.medWaste.recordDestruction, { ...entry, leadId: s.leadId, witnessTitle: "RN", secondWitnessName: undefined })).rejects.toThrow(/Second witness/);
    await s.tech.mutation(api.medWaste.recordDestruction, { ...entry, leadId: s.leadId, witnessTitle: "RN" });

    const view = await s.nurse.query(api.medWaste.overview, { today: "2026-12-16" });
    expect(view?.destructions).toHaveLength(1);
    expect(view?.destructions[0]).toMatchObject({ residentName: "Margaret Smith", destroyedByName: "Tess Tech", isControlled: true });
    expect(view?.months.find((m) => m.month === "2026-11")).toMatchObject({ entries: 1, audit: null });
    expect((await s.far.query(api.medWaste.overview, { today: "2026-12-16" }))?.destructions).toHaveLength(0);
  });

  it("signs a two-person audit once per finished month", async () => {
    const s = await setup();
    await s.tech.mutation(api.medWaste.recordDestruction, { ...entry, witnessTitle: "RN" });
    const audit = { month: "2026-11", auditedOn: "2026-12-02", secondAuditorName: "Tess Tech", allComplete: true, storageSecure: true };
    await expect(s.tech.mutation(api.medWaste.recordAudit, audit)).rejects.toThrow(/nursing leadership/);
    await expect(s.nurse.mutation(api.medWaste.recordAudit, { ...audit, month: "2026-12" })).rejects.toThrow(/after it ends/);
    await expect(s.nurse.mutation(api.medWaste.recordAudit, { ...audit, secondAuditorName: "Nora Nurse" })).rejects.toThrow(/someone else/);
    await expect(s.nurse.mutation(api.medWaste.recordAudit, { ...audit, storageSecure: false })).rejects.toThrow(/Describe/);
    await s.nurse.mutation(api.medWaste.recordAudit, audit);
    await expect(s.nurse.mutation(api.medWaste.recordAudit, audit)).rejects.toThrow(/already/);
    const view = await s.nurse.query(api.medWaste.overview, { today: "2026-12-16" });
    expect(view?.months.find((m) => m.month === "2026-11")?.audit).toMatchObject({ auditorName: "Nora Nurse", secondAuditorName: "Tess Tech" });
  });

  it("validates waste pickups", async () => {
    const s = await setup();
    const p = { kind: "sharps", pickupDate: "2026-12-10", hauler: "Stericycle", containers: 3 } as const;
    await expect(s.tech.mutation(api.medWaste.recordPickup, { ...p, containers: 0 })).rejects.toThrow(/containers/);
    await expect(s.tech.mutation(api.medWaste.recordPickup, { ...p, hauler: " " })).rejects.toThrow(/hauler/);
    await s.tech.mutation(api.medWaste.recordPickup, p);
    expect((await s.tech.query(api.medWaste.overview, { today: "2026-12-16" }))?.pickups).toHaveLength(1);
  });
});
