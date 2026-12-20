import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { modules } from "./test.setup";
import { doseProblem, fluSeasonStart, normalizeVaccines, trackedStatus } from "./residentVaccineLogic";

describe("reading a vaccine card", () => {
  it("keeps known vaccines, real dates, TB results only on TB tests, and one entry per dose", () => {
    const doses = normalizeVaccines([
      { vaccine: "flu", date: "10/2/2025", product: " Fluzone  High-Dose ", result: "negative" },
      { vaccine: "flu", date: "2025-10-02" },
      { vaccine: "tb_skin", date: "2025-01-05", result: "negative" },
      { vaccine: "smallpox", date: "2025-01-01" },
      { vaccine: "covid", date: "not a date", declined: true },
    ]);
    expect(doses).toEqual([
      { vaccine: "flu", date: "2025-10-02", product: "Fluzone High-Dose" },
      { vaccine: "tb_skin", date: "2025-01-05", result: "negative" },
      { vaccine: "covid", declined: true },
    ]);
    expect(normalizeVaccines("nope")).toEqual([]);
  });

  it("rejects missing and future dates", () => {
    expect(doseProblem({ vaccine: "flu", date: "" }, "2026-11-10")).toMatch(/Enter the date/);
    expect(doseProblem({ vaccine: "flu", date: "2026-02-30" }, "2026-11-10")).toMatch(/Enter the date/);
    expect(doseProblem({ vaccine: "flu", date: "2026-12-01" }, "2026-11-10")).toMatch(/future/);
    expect(doseProblem({ vaccine: "flu", date: "2026-10-01" }, "2026-11-10")).toBeNull();
  });
});

describe("what's current", () => {
  const today = "2026-11-10";
  it("counts a flu shot for the season it was given in, starting August 1", () => {
    expect(fluSeasonStart("2026-11-10")).toBe("2026-08-01");
    expect(fluSeasonStart("2026-03-01")).toBe("2025-08-01");
    expect(trackedStatus("flu", [{ vaccine: "flu", date: "2026-09-15" }], today).status).toBe("current");
    expect(trackedStatus("flu", [{ vaccine: "flu", date: "2026-07-20" }], today)).toMatchObject({ status: "due", detail: "Not yet this season" });
    expect(trackedStatus("flu", [], today)).toMatchObject({ status: "due", detail: "None on file" });
  });

  it("counts COVID for a year, pneumonia once, and flags a positive TB result", () => {
    expect(trackedStatus("covid", [{ vaccine: "covid", date: "2025-12-01" }], today).status).toBe("current");
    expect(trackedStatus("covid", [{ vaccine: "covid", date: "2025-10-01" }], today).status).toBe("due");
    expect(trackedStatus("pneumonia", [{ vaccine: "pneumonia", date: "2015-01-01" }], today).status).toBe("current");
    expect(trackedStatus("tb", [{ vaccine: "tb_blood", date: "2024-01-01", result: "negative" }], today).status).toBe("current");
    expect(trackedStatus("tb", [{ vaccine: "tb_skin", date: "2026-01-01", result: "positive" }], today).status).toBe("positive");
  });

  it("shows a refusal this season as declined, but a later shot wins", () => {
    expect(trackedStatus("flu", [{ vaccine: "flu", date: "2026-09-01", declined: true }], today).status).toBe("declined");
    expect(trackedStatus("flu", [{ vaccine: "flu", date: "2026-09-01", declined: true }, { vaccine: "flu", date: "2026-10-01" }], today).status).toBe("current");
    expect(trackedStatus("flu", [{ vaccine: "flu", date: "2025-09-01", declined: true }], today).status).toBe("due");
  });
});

async function setup() {
  const t = convexTest(schema, modules);
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "Lehi", slug: "lehi" }));
  const otherLocation = await t.run((ctx) => ctx.db.insert("locations", { name: "Murray", slug: "murray" }));
  const asUser = async (subject: string, name: string, role: "nursing" | "front_desk" | "cna", loc: Id<"locations"> = locationId) => {
    const who = t.withIdentity({ subject, name });
    await who.mutation(api.users.updateCurrentUser, {});
    const me = await who.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch("users", me!._id, { role, locationId: loc, name }));
    return { who, id: me!._id };
  };
  const nurse = await asUser("nurse", "Nora Nurse", "nursing");
  const desk = await asUser("desk", "Dee Desk", "front_desk");
  const awayNurse = await asUser("away", "Ali Away", "nursing", otherLocation);
  const rose = await t.run((ctx) => ctx.db.insert("leads", { firstName: "Rose", lastName: "Tyler", locationId, stage: "moved_in", createdBy: nurse.id }));
  const storageId = await t.run((ctx) => ctx.storage.store(new Blob(["%PDF"], { type: "application/pdf" })));
  const id = await t.run((ctx) => ctx.db.insert("scan_inbox", {
    locationId, storageId, fileName: "vaccines.pdf", mimeType: "application/pdf", status: "reading",
    uploadedBy: nurse.id, uploadedByName: "Nora Nurse", uploadedAt: new Date().toISOString(), startedAt: new Date().toISOString(),
  }));
  await t.mutation(internal.scanInbox.saveResult, {
    id,
    result: {
      ok: true,
      raw: JSON.stringify({
        target: "vaccine:record", personKind: "resident", personName: "TYLER, ROSE",
        vaccines: [{ vaccine: "flu", date: "2025-10-02" }, { vaccine: "tb_skin", date: "2025-01-05", result: "negative" }],
      }),
    },
  });
  return { t, id, nurse, desk, awayNurse, rose };
}

describe("recording vaccines from a scan", () => {
  it("matches the resident and keeps each dose for review", async () => {
    const { t, id, rose } = await setup();
    const row = await t.run((ctx) => ctx.db.get("scan_inbox", id));
    expect(row).toMatchObject({ status: "ready", matchedLeadId: rose });
    expect(row?.vaccines).toHaveLength(2);
  });

  it("saves confirmed doses once, links the scan, and files it", async () => {
    const { t, id, nurse, rose } = await setup();
    const doses = [{ vaccine: "flu" as const, date: "2025-10-02" }, { vaccine: "tb_skin" as const, date: "2025-01-05", result: "negative" as const }];
    const res = await nurse.who.mutation(api.residentVaccines.recordFromScan, { id, leadId: rose, doses });
    expect(res).toEqual({ added: 2, personName: "Rose Tyler" });
    const row = await t.run((ctx) => ctx.db.get("scan_inbox", id));
    expect(row).toMatchObject({ status: "filed", filedTarget: "vaccine:record", filedLeadId: rose });
    const history = await nurse.who.query(api.residentVaccines.forResident, { leadId: rose });
    expect(history?.doses.map((d) => d.vaccine)).toEqual(["flu", "tb_skin"]);
    // Adding the same dose by hand is skipped, not doubled
    expect(await nurse.who.mutation(api.residentVaccines.add, { leadId: rose, doses: [doses[0]] })).toEqual({ added: 0 });
    await expect(nurse.who.mutation(api.residentVaccines.recordFromScan, { id, leadId: rose, doses })).rejects.toThrow(/Already recorded/);
  });

  it("keeps immunizations to clinical roles at that community", async () => {
    const { id, desk, awayNurse, nurse, rose } = await setup();
    const dose = [{ vaccine: "flu" as const, date: "2025-10-02" }];
    await expect(desk.who.mutation(api.residentVaccines.recordFromScan, { id, leadId: rose, doses: dose })).rejects.toThrow(/record vaccines/);
    expect(await desk.who.query(api.residentVaccines.forResident, { leadId: rose })).toBeNull();
    await expect(awayNurse.who.mutation(api.residentVaccines.add, { leadId: rose, doses: dose })).rejects.toThrow(/not found|isn't in your community/);
    await expect(nurse.who.mutation(api.scanInbox.file, { id, target: "vaccine:record", leadId: rose })).rejects.toThrow(/Review and record/);
  });

  it("lists current residents with what each is missing", async () => {
    const { nurse, rose } = await setup();
    await nurse.who.mutation(api.residentVaccines.add, { leadId: rose, doses: [{ vaccine: "pneumonia", date: "2020-05-01" }] });
    const res = await nurse.who.query(api.residentVaccines.tracker, { today: "2026-11-10" });
    const r = res?.residents.find((x) => x._id === rose);
    expect(r?.statuses.pneumonia.status).toBe("current");
    expect(r?.statuses.flu.status).toBe("due");
  });
});
