import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { doseBlocker, givenLabel } from "./medAssistLogic.ts";
import { COSIGN_HOURS, cosignDeadline, cosignState, fridgeInRange } from "./medOversightLogic.ts";

describe("72-hour co-sign", () => {
  const entered = "2026-12-14T08:00:00.000Z";
  it("is due 72 hours after entry", () => {
    expect(cosignDeadline(entered)).toBe("2026-12-17T08:00:00.000Z");
    expect(COSIGN_HOURS).toBe(72);
  });
  it("goes overdue after the deadline and remembers late signatures", () => {
    expect(cosignState(entered, null, Date.parse("2026-12-17T07:59:00Z"))).toBe("pending");
    expect(cosignState(entered, null, Date.parse("2026-12-17T08:01:00Z"))).toBe("overdue");
    expect(cosignState(entered, "2026-12-16T09:00:00Z", Date.parse("2026-12-20T00:00:00Z"))).toBe("signed");
    expect(cosignState(entered, "2026-12-18T09:00:00Z", Date.parse("2026-12-20T00:00:00Z"))).toBe("signed_late");
  });
});

describe("fridge temperature alert", () => {
  it("accepts 36–46 °F inclusive only", () => {
    expect([35.9, 36, 41, 46, 46.1].map(fridgeInRange)).toEqual([false, true, true, true, false]);
  });
});

describe("medication assistance level rules", () => {
  const base = { level: "total_assist" as const, familyWaiverOnFile: false, status: "given" as const, note: undefined, refusalReason: undefined };
  it("requires a refusal reason code", () => {
    expect(doseBlocker({ ...base, status: "refused" })).toBe("Pick a refusal reason");
    expect(doseBlocker({ ...base, status: "refused", refusalReason: "other" })).toMatch(/Describe/);
    expect(doseBlocker({ ...base, status: "refused", refusalReason: "nausea" })).toBeNull();
  });
  it("blocks family-designated doses without a waiver", () => {
    expect(doseBlocker({ ...base, level: "family" })).toMatch(/waiver/);
    expect(doseBlocker({ ...base, level: "family", familyWaiverOnFile: true })).toMatch(/family member/);
    expect(doseBlocker({ ...base, level: "family", familyWaiverOnFile: true, note: "Daughter Ann" })).toBeNull();
  });
  it("asks staff to note observation for self-administering residents", () => {
    expect(doseBlocker({ ...base, level: "self_administer" })).toMatch(/self-administers/);
    expect(givenLabel("self_administer")).toBe("Observed taking");
    expect(givenLabel(undefined)).toBe("Given");
  });
});

async function setup() {
  const t = convexTest(schema, modules);
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const tech = t.withIdentity({ subject: "tech", name: "Tess Tech" });
  const nurse = t.withIdentity({ subject: "nurse", name: "Nora Nurse" });
  await tech.mutation(api.users.updateCurrentUser, {});
  await nurse.mutation(api.users.updateCurrentUser, {});
  const { leadId, medId } = await t.run(async (ctx) => {
    const users = await ctx.db.query("users").collect();
    for (const u of users) {
      await ctx.db.patch(u._id, { role: u.name === "Tess Tech" ? "med_tech" : "nursing", locationId });
      // Security milestone: med and resident functions need an unlocked, MFA-verified session
      { const now = Date.now(); await ctx.db.insert("staff_sessions", { userId: u._id, startedAt: now, lastActivityAt: now, mfaVerifiedAt: now }); }
    }
    const leadId = await ctx.db.insert("leads", { firstName: "Margaret", lastName: "Smith", stage: "moved_in", locationId, createdBy: users[0]._id });
    const medId = await ctx.db.insert("medications", {
      leadId, name: "Lisinopril", dose: "5 mg", route: "oral", frequency: "daily", type: "scheduled", timeWindows: ["morning"], isActive: true,
    });
    return { leadId, medId };
  });
  return { t, tech, nurse, leadId, medId };
}


describe("eMAR hardening", () => {
  it("only nursing sets the level, and it governs charting", async () => {
    const { t, tech, nurse, leadId, medId } = await setup();
    const d = { leadId, medicationId: medId, date: "2026-12-17", timeWindow: "morning" };
    await expect(tech.mutation(api.medAssist.setLevel, { leadId, level: "family", familyWaiverOnFile: false })).rejects.toThrow(/nursing/);
    await nurse.mutation(api.medAssist.setLevel, { leadId, level: "family", familyWaiverOnFile: false });
    await expect(tech.mutation(api.medications.recordAdministration, { ...d, status: "given", note: "Daughter" })).rejects.toThrow(/waiver/);
    await expect(tech.mutation(api.medications.recordAdministration, { ...d, status: "refused" })).rejects.toThrow(/refusal reason/);

    await tech.mutation(api.medications.recordAdministration, { ...d, status: "refused", refusalReason: "nausea", notifyRn: true });
    const rows = await t.run(async (ctx) => ({
      admin: await ctx.db.query("med_administrations").first(),
      notes: await ctx.db.query("notifications").collect(),
      audit: await ctx.db.query("audit_logs").collect(),
    }));
    expect(rows.admin).toMatchObject({ status: "refused", refusalReason: "nausea", rnNotified: true });
    expect(rows.notes.map((n) => n.title)).toContain("Medication refused: Margaret Smith");
    expect(rows.audit.map((a) => a.action)).toContain("med_assist.level_set");
  });

  it("reports a med error as an incident, tells the nurse and audit logs it", async () => {
    const { t, tech, leadId, medId } = await setup();
    const id = await tech.mutation(api.medAssist.reportMedError, { leadId, medicationId: medId, date: "2026-12-17", timeWindow: "morning", description: "Given 3 hours late", severity: "low" });
    const rows = await t.run(async (ctx) => ({
      incident: await ctx.db.get(id),
      notes: await ctx.db.query("notifications").collect(),
      audit: await ctx.db.query("audit_logs").collect(),
    }));
    expect(rows.incident).toMatchObject({ incidentType: "medication_error", leadId, status: "open" });
    expect(rows.incident?.description).toContain("Lisinopril 5 mg");
    expect(rows.notes.some((n) => n.title.startsWith("Medication error"))).toBe(true);
    expect(rows.audit.map((a) => a.action)).toContain("incident.med_error");
  });

  it("shows pending co-signs on the next Med Pass", async () => {
    const { tech, nurse, leadId } = await setup();
    await tech.mutation(api.medications.addMedication, { leadId, name: "Metformin", dose: "500 mg", route: "oral", frequency: "daily", type: "scheduled", timeWindows: ["morning"] });
    const alerts = await nurse.query(api.medAssist.passAlerts, { leadIds: [leadId] });
    expect(alerts[leadId].pendingCosigns.map((c) => c.medName)).toEqual(["Metformin 500 mg"]);
  });
});
