import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { abuseReportMissing } from "./abuseReportLogic.ts";
import { ADL_ITEMS, dependentAdlCount, exceedsTypeIDependency } from "./stateAssessmentLogic.ts";

describe("Type I ADL limit", () => {
  const levels = (dependent: number) =>
    Object.fromEntries(ADL_ITEMS.map((i, n) => [i.key, n < dependent ? ("dependent" as const) : ("assistance" as const)]));

  it("counts dependent ADLs only", () => {
    expect(dependentAdlCount(levels(0))).toBe(0);
    expect(dependentAdlCount({ ...levels(2), communication: "dependent" })).toBe(2);
  });

  it("flags Type I with more than 3 dependent ADLs", () => {
    expect(exceedsTypeIDependency({ criteria: "type_i", levels: levels(3) })).toBe(false);
    expect(exceedsTypeIDependency({ criteria: "type_i", levels: levels(4) })).toBe(true);
    expect(exceedsTypeIDependency({ criteria: "type_ii", levels: levels(8) })).toBe(false);
  });
});

describe("APS report section", () => {
  const now = Date.parse("2026-12-17T18:00:00Z");
  const full = { incidentType: "abuse_neglect", apsReportNumber: "26-1", apsReportedAt: "2026-12-17T17:00:00Z", apsReporterName: "Ann" };

  it("only applies to suspected abuse", () => {
    expect(abuseReportMissing({ incidentType: "fall" }, now)).toEqual([]);
  });

  it("requires report #, time and reporter", () => {
    expect(abuseReportMissing({ incidentType: "abuse_neglect" }, now)).toEqual(["APS report number", "Date and time reported to APS", "Who made the report"]);
    expect(abuseReportMissing(full, now)).toEqual([]);
    expect(abuseReportMissing({ ...full, apsReportedAt: "2026-12-18T17:00:00Z" }, now)).toEqual(["APS report time can't be in the future"]);
  });

  it("wants police agency and report # together", () => {
    expect(abuseReportMissing({ ...full, lawEnforcementAgency: "SGPD" }, now)).toEqual(["Law enforcement agency and report number"]);
    expect(abuseReportMissing({ ...full, lawEnforcementAgency: "SGPD", lawEnforcementReportNumber: "9" }, now)).toEqual([]);
  });
});

async function setup() {
  const t = convexTest(schema, modules);
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const nurse = t.withIdentity({ subject: "nurse", name: "Nora Nurse" });
  await nurse.mutation(api.users.updateCurrentUser, {});
  const leadId = await t.run(async (ctx) => {
    const u = (await ctx.db.query("users").first())!;
    await ctx.db.patch(u._id, { role: "nursing", locationId });
    return ctx.db.insert("leads", { firstName: "Margaret", lastName: "Smith", stage: "moved_in", locationId, createdBy: u._id, moveInDate: "2026-06-01" });
  });
  return { t, nurse, leadId };
}

const incident = { incidentType: "fall", severity: "moderate", status: "open", incidentDate: "2026-12-16", incidentTime: "08:30", description: "Found on floor" } as const;

describe("significant change from an incident", () => {
  it("logs the change, starts the notice timer and opens a reassessment task", async () => {
    const { t, nurse, leadId } = await setup();
    const id = await nurse.mutation(api.incidents.create, { ...incident, leadId, significantChange: true });
    const rows = await t.run(async (ctx) => ({
      changes: await ctx.db.query("significant_changes").collect(),
      tasks: await ctx.db.query("tasks").collect(),
      incident: await ctx.db.get(id),
      review: await ctx.db.query("resident_reviews").collect(),
    }));
    expect(rows.changes).toHaveLength(1);
    expect(rows.changes[0]).toMatchObject({ source: "incident", sourceId: id, observedDate: "2026-12-16" });
    expect(rows.changes[0].notifiedAt).toBeUndefined();
    expect(rows.tasks[0]).toMatchObject({ leadId, priority: "urgent", dueDate: "2026-12-23", status: "todo" });
    expect(rows.incident?.significantChangeId).toBe(rows.changes[0]._id);
    expect(rows.review.map((r) => r.kind).sort()).toEqual(["reassessment", "service_plan"]);

    // Editing again doesn't log a second change
    await nurse.mutation(api.incidents.update, { id, ...incident, leadId, significantChange: true, description: "Found on floor, no injury" });
    expect(await t.run((ctx) => ctx.db.query("significant_changes").collect())).toHaveLength(1);
  });

  it("flags vitals too", async () => {
    const { t, nurse, leadId } = await setup();
    await nurse.mutation(api.vitals.logVitals, { leadId, recordedAt: new Date(Date.now() - 60_000).toISOString(), systolic: 180, significantChange: true, changeNote: "BP spike, new confusion" });
    const changes = await t.run((ctx) => ctx.db.query("significant_changes").collect());
    expect(changes[0]).toMatchObject({ source: "vitals", change: "BP spike, new confusion" });
  });
});

describe("suspected abuse report", () => {
  it("is required before saving and is audit logged", async () => {
    const { t, nurse, leadId } = await setup();
    const abuse = { ...incident, incidentType: "abuse_neglect" as const, leadId };
    await expect(nurse.mutation(api.incidents.create, abuse)).rejects.toThrow(/APS report/);
    const id = await nurse.mutation(api.incidents.create, {
      ...abuse, apsReportNumber: "26-118843", apsReportedAt: new Date(Date.now() - 60_000).toISOString(), apsReporterName: "Nora Nurse",
    });
    await nurse.mutation(api.incidentInvestigations.addNote, { id, note: "Interviewed night CNA" });
    const data = await nurse.query(api.incidentInvestigations.get, { id });
    expect(data.notes.map((n) => n.note)).toEqual(["Interviewed night CNA"]);
    const audit = await t.run((ctx) => ctx.db.query("audit_logs").collect());
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(["incident.aps_report", "incident.investigation_note"]));
  });
});
