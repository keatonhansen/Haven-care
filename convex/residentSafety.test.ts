import { describe, expect, it } from "vitest";
import { staffTest as convexTest } from "./staff.testkit";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

async function setup() {
  const t = convexTest(schema, modules);
  const [sg, lehi] = await t.run(async (ctx) => [
    await ctx.db.insert("locations", { name: "St. George", slug: "sg", isActive: true }),
    await ctx.db.insert("locations", { name: "Lehi", slug: "lehi", isActive: true }),
  ]);
  const as = (subject: string) => t.withIdentity({ subject, name: subject });
  for (const s of ["nurse", "maint", "other"]) await as(s).mutation(api.users.updateCurrentUser, {});
  const ids = await t.run(async (ctx) => {
    const users = await ctx.db.query("users").collect();
    const id = (n: string) => users.find((u) => u.name === n)!._id;
    await ctx.db.patch(id("nurse"), { role: "nursing", locationId: sg });
    await ctx.db.patch(id("maint"), { role: "maintenance", locationId: sg });
    await ctx.db.patch(id("other"), { role: "nursing", locationId: lehi });
    const blank = await ctx.db.insert("leads", { firstName: "Blank", lastName: "Record", stage: "moved_in", locationId: sg, createdBy: id("nurse") });
    const full = await ctx.db.insert("leads", {
      firstName: "Full", lastName: "Record", stage: "moved_in", locationId: sg, createdBy: id("nurse"),
      advanceDirective: "dnr", allergies: "Penicillin", dietaryRestrictions: "Pureed", mobilityAids: "Walker", unitNumber: "9",
    });
    await ctx.db.insert("rooms", { roomNumber: "104", roomType: "private", status: "occupied", locationId: sg, currentLeadId: full });
    await ctx.db.insert("assessments", { leadId: full, assessmentType: "fall_risk", status: "completed", fallRiskLevel: "high", completedDate: "2026-12-01", createdBy: id("nurse") });
    await ctx.db.insert("evacuation_profiles", { leadId: full, locationId: sg, assistance: "one_assist", needs: ["walker"], updatedAt: "2026-12-01T00:00:00Z", updatedByName: "Nina" });
    return { blank, full };
  });
  return { t, as, ...ids };
}

describe("residentSafety.forResident", () => {
  it("reports every missing safety value for a blank record", async () => {
    const { as, blank } = await setup();
    const res = await as("nurse").query(api.residentSafety.forResident, { leadId: blank });
    expect(res?.room).toBeNull();
    const s = res!.summary;
    expect([s.codeStatus, s.allergies, s.diet, s.fallRisk, s.mobility, s.evacuation].map((f) => f.state)).toEqual(
      ["missing", "missing", "missing", "missing", "missing", "missing"],
    );
  });

  it("returns recorded values and the room from the room board", async () => {
    const { as, full } = await setup();
    const res = await as("nurse").query(api.residentSafety.forResident, { leadId: full });
    expect(res?.room).toBe("104");
    expect(res?.summary.codeStatus).toEqual({ state: "recorded", value: "dnr" });
    expect(res?.summary.fallRisk).toEqual({ state: "recorded", value: { level: "high", assessedOn: "2026-12-01", score: null } });
    expect(res?.summary.evacuation.state).toBe("recorded");
  });

  it("hides care details from maintenance without calling them missing", async () => {
    const { as, full } = await setup();
    const s = (await as("maint").query(api.residentSafety.forResident, { leadId: full }))!.summary;
    expect(s.allergies.state).toBe("restricted");
    expect(s.diet.state).toBe("restricted");
    expect(s.fallRisk.state).toBe("restricted");
    // Everyone can see code status and the evacuation roster
    expect(s.codeStatus.state).toBe("recorded");
    expect(s.evacuation.state).toBe("recorded");
  });

  it("returns null for another community, a bad id, or a signed-out caller", async () => {
    const { t, as, full } = await setup();
    expect(await as("other").query(api.residentSafety.forResident, { leadId: full })).toBeNull();
    expect(await as("nurse").query(api.residentSafety.forResident, { leadId: "not-an-id" })).toBeNull();
    expect(await t.query(api.residentSafety.forResident, { leadId: full })).toBeNull();
  });
});

describe("leads.get with a bad address", () => {
  it("returns null instead of crashing on a malformed id", async () => {
    const { as } = await setup();
    expect(await as("nurse").query(api.leads.get, { id: "nonsense" })).toBeNull();
  });
});
