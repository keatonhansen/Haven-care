import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

async function setup(role: "nursing" | "cna" | "med_tech" | "front_desk" = "nursing") {
  const t = convexTest(schema, modules);
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const staff = t.withIdentity({ subject: "staff", name: "Nora Nurse" });
  await staff.mutation(api.users.updateCurrentUser, {});
  const { leadId, importId } = await t.run(async (ctx) => {
    const user = (await ctx.db.query("users").first())!;
    await ctx.db.patch(user._id, { role, locationId });
    const leadId = await ctx.db.insert("leads", {
      firstName: "Margaret", lastName: "Smith", stage: "moved_in", locationId, createdBy: user._id, allergies: "Penicillin",
    });
    const storageId = await ctx.storage.store(new Blob(["x"], { type: "application/pdf" }));
    const now = new Date().toISOString();
    const importId = await ctx.db.insert("chart_imports", {
      leadId, locationId, storageId, fileName: "discharge.pdf", mimeType: "application/pdf", status: "reading",
      uploadedBy: user._id, uploadedByName: "Nora Nurse", uploadedAt: now, startedAt: now,
    });
    return { leadId, importId };
  });
  return { t, staff, leadId, importId };
}

const extracted = {
  profile: { allergies: "Sulfa", diagnoses: "CHF, COPD", advanceDirective: "dnr", medicareNumber: "1EG4TE5MK73" },
  medications: [], hasPhysicianSignature: false, vitals: [],
};

describe("chart imports", () => {
  it("shows a diff once read and charts only the checked fields", async () => {
    const { t, staff, leadId, importId } = await setup();
    await t.mutation(internal.chartImports.saveResult, { importId, result: { ok: true, extracted } });
    const [row] = (await staff.query(api.chartImports.listForResident, { leadId }))!;
    expect(row.status).toBe("ready");
    expect(row.diff.find((d) => d.key === "allergies")?.status).toBe("different");

    await staff.mutation(api.chartImports.apply, { id: importId, values: { diagnoses: "CHF, COPD", advanceDirective: "dnr" } });
    const lead = await t.run((ctx) => ctx.db.get(leadId));
    expect(lead).toMatchObject({ diagnoses: "CHF, COPD", advanceDirective: "dnr", allergies: "Penicillin" });
    expect(lead?.medicareNumber).toBeUndefined();

    await expect(staff.mutation(api.chartImports.apply, { id: importId, values: { allergies: "Sulfa" } })).rejects.toThrow(/already handled/);
  });

  it("refuses fields outside the chart list", async () => {
    const { t, staff, importId } = await setup();
    await t.mutation(internal.chartImports.saveResult, { importId, result: { ok: true, extracted } });
    await expect(staff.mutation(api.chartImports.apply, { id: importId, values: { stage: "moved_out" } })).rejects.toThrow(/Unknown field/);
  });

  it("is limited to roles that chart paperwork", async () => {
    const { staff, leadId } = await setup("cna");
    expect(await staff.query(api.chartImports.listForResident, { leadId })).toBeNull();
    await expect(staff.mutation(api.chartImports.generateUploadUrl, { leadId })).rejects.toThrow(/role/);
  });

  it("records a failed read so staff can retry", async () => {
    const { t, staff, leadId, importId } = await setup();
    await t.mutation(internal.chartImports.saveResult, { importId, result: { ok: false, error: "Reading service error (500)" } });
    const [row] = (await staff.query(api.chartImports.listForResident, { leadId }))!;
    expect(row).toMatchObject({ status: "failed", error: "Reading service error (500)" });
  });
});

const clinical = {
  ...extracted,
  profile: {},
  documentDate: "2026-10-01",
  medications: [{ name: "Lisinopril", dose: "10 mg", route: "PO", frequency: "BID" }],
  hasPhysicianSignature: true,
  vitals: [{ date: "2026-09-30", weight: 142, systolic: 128, diastolic: 76 }, { pulse: 70 }],
  clinicalSummary: "Admitted for CHF exacerbation; diuresed and discharged stable.",
};
const lisinopril = { name: "Lisinopril", dose: "10 mg", route: "oral" as const, frequency: "BID", type: "scheduled" as const, timeWindows: ["morning", "evening"] };

describe("charting medications, vitals and notes from a document", () => {
  it("holds medications until a signed order is confirmed", async () => {
    const { t, staff, importId } = await setup();
    await t.mutation(internal.chartImports.saveResult, { importId, result: { ok: true, extracted: clinical } });
    await expect(staff.mutation(api.chartImports.apply, { id: importId, values: {}, meds: [lisinopril] })).rejects.toThrow(/signed physician order/);
    expect(await t.run((ctx) => ctx.db.query("medications").collect())).toHaveLength(0);
  });

  it("sends a med tech's medications to the 72-hour nurse co-sign queue", async () => {
    const { t, staff, leadId, importId } = await setup("med_tech");
    await t.mutation(internal.chartImports.saveResult, { importId, result: { ok: true, extracted: clinical } });
    await staff.mutation(api.chartImports.apply, { id: importId, values: {}, meds: [lisinopril], signedOrderConfirmed: true });
    const [med] = await t.run((ctx) => ctx.db.query("medications").collect());
    expect(med).toMatchObject({ leadId, name: "Lisinopril", timeWindows: ["morning", "evening"], isActive: true, sourceImportId: importId });
    const cosigns = await t.run((ctx) => ctx.db.query("med_cosigns").collect());
    expect(cosigns).toHaveLength(1);
    expect(cosigns[0]).toMatchObject({ medicationId: med._id, status: "pending", action: "added" });
  });

  it("needs no co-sign for a nurse's own entry", async () => {
    const { t, staff, importId } = await setup("nursing");
    await t.mutation(internal.chartImports.saveResult, { importId, result: { ok: true, extracted: clinical } });
    await staff.mutation(api.chartImports.apply, { id: importId, values: {}, meds: [lisinopril], signedOrderConfirmed: true });
    expect(await t.run((ctx) => ctx.db.query("med_cosigns").collect())).toHaveLength(0);
  });

  it("logs the chosen vitals on their dates and saves the note linked to the document", async () => {
    const { t, staff, leadId, importId } = await setup();
    await t.mutation(internal.chartImports.saveResult, { importId, result: { ok: true, extracted: clinical } });
    await staff.mutation(api.chartImports.apply, { id: importId, values: {}, vitalIndexes: [0, 1], note: "Edited: CHF, stable." });
    const vitals = await t.run((ctx) => ctx.db.query("vitals").collect());
    expect(vitals.map((v) => v.recordedAt.slice(0, 10)).sort()).toEqual(["2026-09-30", "2026-10-01"]);
    expect(vitals.find((v) => v.weight === 142)).toMatchObject({ systolic: 128, sourceImportId: importId });
    const [note] = await t.run((ctx) => ctx.db.query("clinical_notes").collect());
    expect(note).toMatchObject({ leadId, finalNote: "Edited: CHF, stable.", sourceImportId: importId, sourceFileName: "discharge.pdf" });
    const [row] = (await staff.query(api.chartImports.listForResident, { leadId }))!;
    expect(row).toMatchObject({ status: "applied", chartedVitals: 2, chartedNote: true, chartedMeds: 0 });
  });

  it("keeps front desk to profile fields", async () => {
    const { t, staff, importId } = await setup("front_desk");
    await t.mutation(internal.chartImports.saveResult, { importId, result: { ok: true, extracted: clinical } });
    await expect(staff.mutation(api.chartImports.apply, { id: importId, values: {}, vitalIndexes: [0] })).rejects.toThrow(/nurses and med techs/);
  });
});
