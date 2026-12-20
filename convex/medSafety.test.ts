import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { modules } from "./test.setup";

async function setup() {
  const t = convexTest(schema, modules);
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const nurse = t.withIdentity({ subject: "nurse", name: "Nurse Joy" });
  await nurse.mutation(api.users.updateCurrentUser, {});
  const { leadId, medId, prnId } = await t.run(async (ctx) => {
    const user = await ctx.db.query("users").first();
    if (!user) throw new Error("no user");
    await ctx.db.patch(user._id, { role: "nursing", locationId });
    // Security milestone: med and resident functions need an unlocked, MFA-verified session
    { const now = Date.now(); await ctx.db.insert("staff_sessions", { userId: user._id, startedAt: now, lastActivityAt: now, mfaVerifiedAt: now }); }
    const leadId = await ctx.db.insert("leads", {
      firstName: "Margaret", lastName: "Smith", stage: "moved_in", locationId, createdBy: user._id,
    });
    const base = { leadId, route: "oral" as const, frequency: "daily", isActive: true };
    const medId = await ctx.db.insert("medications", {
      ...base, name: "Oxycodone", dose: "5 mg", type: "scheduled", timeWindows: ["morning"], dosesRemaining: 20,
    });
    const prnId = await ctx.db.insert("medications", { ...base, name: "Tylenol", dose: "500 mg", type: "prn", timeWindows: [] });
    return { leadId, medId, prnId: prnId as Id<"medications"> };
  });
  return { t, nurse, leadId, medId, prnId, locationId };
}

const countArgs = (medicationId: Id<"medications">, actualCount: number, note?: string) => ({
  medicationId, shift: "day" as const, actualCount, witnessName: "Sam Lee", note,
});

describe("controlled substance counts", () => {
  it("flags a discrepancy when the physical count does not match the expected supply", async () => {
    const { t, nurse, medId } = await setup();
    await nurse.mutation(api.medSafety.setControlled, { medicationId: medId, isControlled: true });

    const ok = await nurse.mutation(api.medSafety.recordCount, countArgs(medId, 20));
    expect(ok.isDiscrepancy).toBe(false);

    // A mismatch requires an explanation
    await expect(nurse.mutation(api.medSafety.recordCount, countArgs(medId, 18))).rejects.toThrow();
    const bad = await nurse.mutation(api.medSafety.recordCount, countArgs(medId, 18, "Two tablets dropped"));
    expect(bad).toMatchObject({ isDiscrepancy: true, expectedCount: 20 });

    const [open] = await nurse.query(api.medSafety.listDiscrepancies, {});
    expect(open?.status).toBe("discrepancy");
    const notes = await t.run((ctx) => ctx.db.query("notifications").collect());
    expect(notes.some((n) => n.title.includes("discrepancy"))).toBe(true);

    // Resolving and accepting the physical count corrects the on-hand supply
    if (!open) throw new Error("missing discrepancy");
    await nurse.mutation(api.medSafety.resolveDiscrepancy, { id: open._id, resolutionNote: "Wasted, witnessed", acceptActualCount: true });
    const med = await t.run((ctx) => ctx.db.get(medId));
    expect(med?.dosesRemaining).toBe(18);
    await expect(
      nurse.mutation(api.medSafety.resolveDiscrepancy, { id: open._id, resolutionNote: "again", acceptActualCount: false }),
    ).rejects.toThrow();
  });

  it("requires a witness and only counts controlled medications", async () => {
    const { nurse, medId } = await setup();
    await expect(nurse.mutation(api.medSafety.recordCount, countArgs(medId, 20))).rejects.toThrow();
    await nurse.mutation(api.medSafety.setControlled, { medicationId: medId, isControlled: true });
    await expect(nurse.mutation(api.medSafety.recordCount, { ...countArgs(medId, 20), witnessName: " " })).rejects.toThrow();
  });
});

describe("PRN effectiveness follow-up", () => {
  it("lists given PRN doses until a follow-up is recorded", async () => {
    const { t, nurse, leadId, prnId } = await setup();
    const date = "2026-10-01";
    await nurse.mutation(api.medications.recordAdministration, {
      medicationId: prnId, leadId, date, timeWindow: "prn", status: "given", prnReason: "Headache",
    });

    const [pending] = await nurse.query(api.medSafety.listPrnFollowUps, { dates: [date] });
    expect(pending).toMatchObject({ medName: "Tylenol", prnReason: "Headache" });
    if (!pending) throw new Error("missing follow-up");

    // "Not effective" needs a note and alerts supervisors
    await expect(
      nurse.mutation(api.medSafety.recordPrnFollowUp, { administrationId: pending._id, effectiveness: "not_effective" }),
    ).rejects.toThrow();
    await nurse.mutation(api.medSafety.recordPrnFollowUp, {
      administrationId: pending._id, effectiveness: "not_effective", note: "Still reports pain 7/10",
    });

    expect(await nurse.query(api.medSafety.listPrnFollowUps, { dates: [date] })).toHaveLength(0);
    const notes = await t.run((ctx) => ctx.db.query("notifications").collect());
    expect(notes.some((n) => n.title === "PRN not effective")).toBe(true);
  });
});

describe("dose compliance", () => {
  it("returns each scheduled dose with its administration status", async () => {
    const { nurse, leadId, medId } = await setup();
    await nurse.mutation(api.medications.recordAdministration, {
      medicationId: medId, leadId, date: "2026-10-02", timeWindow: "morning", status: "refused", note: "Asleep",
    });
    const { doses } = await nurse.query(api.medSafety.getDoseCompliance, { startDate: "2026-10-01", endDate: "2026-10-02" });
    expect(doses).toHaveLength(2);
    expect(doses.find((d) => d.date === "2026-10-01")?.status).toBeNull();
    expect(doses.find((d) => d.date === "2026-10-02")?.status).toBe("refused");
    await expect(
      nurse.query(api.medSafety.getDoseCompliance, { startDate: "2026-09-01", endDate: "2026-10-02" }),
    ).rejects.toThrow();
  });
});
