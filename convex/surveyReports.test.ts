import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

async function setup(role: "nursing" | "cna" = "nursing") {
  const t = convexTest(schema, modules);
  const [locA, locB] = await t.run(async (ctx) => [
    await ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }),
    await ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }),
  ]);
  const nurse = t.withIdentity({ subject: "nurse", name: "Nurse Joy" });
  await nurse.mutation(api.users.updateCurrentUser, {});
  const ids = await t.run(async (ctx) => {
    const user = await ctx.db.query("users").first();
    if (!user) throw new Error("no user");
    await ctx.db.patch(user._id, { role, locationId: locA });
    // Security milestone: med and resident functions need an unlocked, MFA-verified session
    { const now = Date.now(); await ctx.db.insert("staff_sessions", { userId: user._id, startedAt: now, lastActivityAt: now, mfaVerifiedAt: now }); }
    const lead = (locationId: typeof locA, firstName: string) =>
      ctx.db.insert("leads", { firstName, lastName: "Test", stage: "moved_in", locationId, createdBy: user._id });
    const leadA = await lead(locA, "Alice");
    const leadB = await lead(locB, "Bob");
    const med = (leadId: typeof leadA) => ctx.db.insert("medications", {
      leadId, name: "Lisinopril", dose: "10 mg", route: "oral", frequency: "daily", type: "scheduled",
      timeWindows: ["morning"], isActive: true,
    });
    return { userId: user._id, leadA, leadB, medA: await med(leadA), medB: await med(leadB) };
  });
  return { t, nurse, locA, locB, ...ids };
}

describe("survey medication exceptions", () => {
  it("lists missed and refused doses for the user's location only", async () => {
    const { nurse, leadA, medA } = await setup();
    await nurse.mutation(api.medications.recordAdministration, {
      medicationId: medA, leadId: leadA, date: "2026-10-02", timeWindow: "morning", status: "refused", note: "Declined",
    });
    const report = await nurse.query(api.surveyReports.getMedicationExceptions, {
      startDate: "2026-10-01", endDate: "2026-10-02", tzOffsetMinutes: 420,
    });
    // Location B's resident is excluded; both of Alice's past doses are exceptions
    expect(report.rows.map((r) => r.residentName)).toEqual(["Alice Test", "Alice Test"]);
    expect(report.rows.map((r) => r.outcome).sort()).toEqual(["missed", "refused"]);
    expect(report.totals).toMatchObject({ scheduled: 2, missed: 1, refused: 1 });
    expect(report.rows.find((r) => r.outcome === "refused")?.staffName).toBe("Nurse Joy");
  });

  it("blocks roles without survey access", async () => {
    const { nurse } = await setup("cna");
    await expect(
      nurse.query(api.surveyReports.getMedicationExceptions, { startDate: "2026-10-01", endDate: "2026-10-02", tzOffsetMinutes: 0 }),
    ).rejects.toThrow();
  });
});

describe("audit trail", () => {
  it("records MAR corrections and medication edits with before/after values", async () => {
    const { t, nurse, leadA, medA } = await setup();
    const dose = { medicationId: medA, leadId: leadA, date: "2026-10-02", timeWindow: "morning" };
    await nurse.mutation(api.medications.recordAdministration, { ...dose, status: "given" });
    await nurse.mutation(api.medications.recordAdministration, { ...dose, status: "refused", correctionReason: "Charted on the wrong resident" });
    await nurse.mutation(api.medications.updateMedication, { id: medA, dose: "20 mg" });

    const logs = await t.run((ctx) => ctx.db.query("audit_logs").collect());
    const correction = logs.find((l) => l.action === "mar.correction");
    expect(correction?.userName).toBe("Nurse Joy");
    expect(JSON.parse(correction?.before ?? "{}")).toMatchObject({ status: "given" });
    const edit = logs.find((l) => l.action === "medication.update");
    expect(JSON.parse(edit?.after ?? "{}")).toEqual({ dose: "20 mg" });

    // Nursing can't export the audit trail; leadership can
    const range = { startIso: "2000-01-01T00:00:00Z", endIso: "2100-01-01T00:00:00Z" };
    await expect(nurse.query(api.surveyReports.getAuditTrail, range)).rejects.toThrow();
    await t.run(async (ctx) => {
      const u = await ctx.db.query("users").first();
      if (u) await ctx.db.patch(u._id, { role: "admin" });
    });
    const trail = await nurse.query(api.surveyReports.getAuditTrail, range);
    expect(trail.rows.length).toBe(logs.length);
  });
});
