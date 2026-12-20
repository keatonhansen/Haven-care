import { staffTest as convexTest } from "./staff.testkit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { NORMAL_RANGES } from "./vitals";
import { defaultHandoffShift, localToUtcMs, previousShift, shiftForWindow, vitalFlags } from "./handoffLogic";

describe("handoff rules", () => {
  it("shows the shift that just ended for the first few hours of a new one", () => {
    expect(defaultHandoffShift(new Date(2026, 9, 26, 7, 0))).toEqual({ date: "2026-10-25", shift: "night" });
    expect(defaultHandoffShift(new Date(2026, 9, 26, 10, 0))).toEqual({ date: "2026-10-26", shift: "day" });
    expect(defaultHandoffShift(new Date(2026, 9, 26, 15, 0))).toEqual({ date: "2026-10-26", shift: "day" });
    expect(defaultHandoffShift(new Date(2026, 9, 26, 23, 0))).toEqual({ date: "2026-10-26", shift: "evening" });
    expect(defaultHandoffShift(new Date(2026, 9, 27, 3, 0))).toEqual({ date: "2026-10-26", shift: "night" });
    expect(previousShift("2026-10-26", "day")).toEqual({ date: "2026-10-25", shift: "night" });
  });

  it("assigns med passes to the shift they're given on", () => {
    expect(shiftForWindow("morning")).toBe("day");
    expect(shiftForWindow("noon")).toBe("day");
    expect(shiftForWindow("evening")).toBe("evening");
    expect(shiftForWindow("bedtime")).toBe("evening");
    expect(shiftForWindow("prn")).toBeNull();
  });

  it("flags only out-of-range vitals, in plain words", () => {
    expect(vitalFlags({ pulse: 72, oxygenSat: 91, temperature: 100.4 }, NORMAL_RANGES)).toEqual(["O2 91%", "Temp 100.4°F"]);
    expect(vitalFlags({ pulse: 72 }, NORMAL_RANGES)).toEqual([]);
  });

  it("converts local incident times to UTC", () => {
    expect(new Date(localToUtcMs("2026-10-26", "15:30", 360)!).toISOString()).toBe("2026-10-26T21:30:00.000Z");
    expect(localToUtcMs("2026-10-26", undefined, 0)).toBeNull();
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const otherLoc = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, role: "cna" | "nursing" | "driver", loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return { identity, userId: me!._id };
  };
  const nurse = await make("nurse", "nursing", locationId);
  const cna = await make("cna", "cna", locationId);
  const leadId = await t.run((ctx) =>
    ctx.db.insert("leads", { firstName: "Jane", lastName: "Doe", stage: "moved_in", unitNumber: "12", locationId, createdBy: nurse.userId }),
  );
  return { locationId, otherLoc, nurse, cna, leadId, make };
}

// Day shift on 2026-10-26 at UTC offset 0 runs 06:00 to 14:00 UTC
const DAY = { date: "2026-10-26", shift: "day" as const, tzOffsetMinutes: 0 };

afterEach(() => {
  vi.useRealTimers();
});

describe("handoff report", () => {
  it("collects incidents, vitals, meds, work orders and appointments from the shift", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-26T15:30:00Z"));
    const t = convexTest(schema, modules);
    const { locationId, otherLoc, nurse, leadId } = await setup(t);
    const by = nurse.userId;

    await t.run(async (ctx) => {
      // Incidents: one in the shift, one later, one at another community
      const base = { leadId, incidentType: "fall" as const, severity: "moderate" as const, status: "open" as const, description: "Slid from chair", createdBy: by };
      await ctx.db.insert("incidents", { ...base, locationId, incidentDate: "2026-10-26", incidentTime: "09:15" });
      await ctx.db.insert("incidents", { ...base, locationId, incidentDate: "2026-10-26", incidentTime: "18:00" });
      await ctx.db.insert("incidents", { ...base, locationId: otherLoc, incidentDate: "2026-10-26", incidentTime: "09:00" });

      await ctx.db.insert("vitals", { leadId, recordedAt: "2026-10-26T08:00:00.000Z", recordedBy: by, oxygenSat: 90 });
      await ctx.db.insert("vitals", { leadId, recordedAt: "2026-10-26T09:00:00.000Z", recordedBy: by, pulse: 80 });

      const medBase = { leadId, dose: "5mg", route: "oral" as const, frequency: "daily", timeWindows: ["morning"], isActive: true };
      const prn = await ctx.db.insert("medications", { ...medBase, name: "Tylenol", type: "prn" });
      const sched = await ctx.db.insert("medications", { ...medBase, name: "Lisinopril", type: "scheduled" });
      await ctx.db.insert("med_administrations", { medicationId: prn, leadId, date: "2026-10-26", timeWindow: "prn", status: "given", administeredAt: "2026-10-26T10:00:00.000Z", prnReason: "Headache" });
      await ctx.db.insert("med_administrations", { medicationId: sched, leadId, date: "2026-10-26", timeWindow: "morning", status: "refused", note: "Nauseous" });
      await ctx.db.insert("med_administrations", { medicationId: sched, leadId, date: "2026-10-26", timeWindow: "bedtime", status: "refused" });

      await ctx.db.insert("work_orders", { locationId, orderType: "plumbing", priority: "urgent", description: "Leaking sink", status: "open", createdBy: by });
      await ctx.db.insert("work_orders", { locationId, orderType: "general", priority: "low", description: "Done already", status: "completed", createdBy: by });

      await ctx.db.insert("appointments", { leadId, title: "Cardiology", type: "other", startTime: "2026-10-27T09:00:00.000Z", endTime: "2026-10-27T10:00:00.000Z", status: "scheduled", createdBy: by });
      await ctx.db.insert("appointments", { leadId, title: "Too far out", type: "other", startTime: "2026-10-29T09:00:00.000Z", endTime: "2026-10-29T10:00:00.000Z", status: "scheduled", createdBy: by });
    });

    const r = (await nurse.identity.query(api.handoff.report, DAY))!;
    expect(r.incidents).toHaveLength(1);
    expect(r.vitals.map((v) => v.flags)).toEqual([["O2 90%"]]);
    expect(r.prnDoses).toMatchObject([{ medication: "Tylenol 5mg", reason: "Headache" }]);
    expect(r.refusedMeds).toMatchObject([{ medication: "Lisinopril 5mg", timeWindow: "morning", note: "Nauseous" }]);
    expect(r.workOrders.map((o) => o.description)).toEqual(["Leaking sink"]);
    expect(r.appointments.map((a) => a.title)).toEqual(["Cardiology"]);
    expect(r.inProgress).toBe(false);
  });

  it("includes missed care from the shift", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-26T05:00:00Z"));
    const t = convexTest(schema, modules);
    const { nurse, leadId } = await setup(t);
    await nurse.identity.mutation(api.careCharting.addTask, { leadId, type: "dressing", label: "Dressing", shifts: ["day"] });
    vi.setSystemTime(new Date("2026-10-26T15:30:00Z"));
    const r = (await nurse.identity.query(api.handoff.report, DAY))!;
    expect(r.missedCare).toMatchObject([{ taskLabel: "Dressing", outcome: "missed" }]);
  });

  it("saves notes and lets each person sign once, with the time kept and audit-logged", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-26T14:05:00Z"));
    const t = convexTest(schema, modules);
    const { nurse, cna } = await setup(t);
    await expect(nurse.identity.mutation(api.handoff.saveNotes, { date: "2026-10-26", shift: "day", notes: "x".repeat(4001) })).rejects.toThrow();
    await nurse.identity.mutation(api.handoff.saveNotes, { date: "2026-10-26", shift: "day", notes: "  Watch Apt 12  " });
    await cna.identity.mutation(api.handoff.acknowledge, { date: "2026-10-26", shift: "day" });
    vi.setSystemTime(new Date("2026-10-26T14:20:00Z"));
    await expect(cna.identity.mutation(api.handoff.acknowledge, { date: "2026-10-26", shift: "day" })).rejects.toThrow(/already signed/);

    const r = (await cna.identity.query(api.handoff.report, DAY))!;
    expect(r.notes).toMatchObject({ text: "Watch Apt 12", by: "nurse" });
    // One row, with the time of the first (real) signature
    expect(r.acks).toEqual([expect.objectContaining({ name: "cna", acknowledgedAt: "2026-10-26T14:05:00.000Z" })]);
    expect(r.acknowledgedByMe).toBe(true);
    expect((await nurse.identity.query(api.handoff.report, DAY))!.acknowledgedByMe).toBe(false);

    const logs = await t.run((ctx) => ctx.db.query("audit_logs").collect());
    const signs = logs.filter((l) => l.action === "shift_handoff.sign");
    expect(signs).toHaveLength(1);
    expect(signs[0]).toMatchObject({ userName: "cna", resourceType: "shift_handoff" });
    expect(signs[0].description).toContain("cna signed the day shift handoff for 2026-10-26");
  });

  it("keeps each community's handoff separate and away from non-care roles", async () => {
    const t = convexTest(schema, modules);
    const { locationId, otherLoc, nurse, make } = await setup(t);
    await nurse.identity.mutation(api.handoff.saveNotes, { date: "2026-10-26", shift: "day", notes: "Community A only" });
    const outsider = await make("out", "nursing", otherLoc);
    const driver = await make("drv", "driver", otherLoc);

    // Location staff asking for another community still get their own
    const r = await outsider.identity.query(api.handoff.report, { ...DAY, locationId });
    expect(r?.locationId).toBe(otherLoc);
    expect(r?.notes.text).toBe("");
    expect(await driver.identity.query(api.handoff.report, DAY)).toBeNull();
    await expect(driver.identity.mutation(api.handoff.acknowledge, { date: "2026-10-26", shift: "day" })).rejects.toThrow();
  });
});

describe("changed since last shift", () => {
  it("lists only what happened inside the shift window", async () => {
    vi.useFakeTimers();
    // The test database only moves forward in time, so set up before the shift starts
    vi.setSystemTime(new Date("2026-10-26T05:00:00Z"));
    const t = convexTest(schema, modules);
    const { nurse, leadId } = await setup(t);
    const at = async (iso: string, content: string) => {
      vi.setSystemTime(new Date(iso));
      await t.run((ctx) => ctx.db.insert("activities", { leadId, userId: nurse.userId, type: "note", content }));
    };
    await at("2026-10-26T05:59:59Z", "Before the shift");
    await at("2026-10-26T06:00:00Z", "At the start");
    vi.setSystemTime(new Date("2026-10-26T10:00:00Z"));
    await t.run((ctx) => ctx.db.insert("audit_logs", {
      action: "update", resourceType: "code_status", description: "Changed Jane Doe's code status to DNR",
      before: '{"status":"full_code"}', after: '{"status":"dnr"}', leadId, userName: "nurse",
    }));
    await at("2026-10-26T13:59:59Z", "Just before the end");
    await at("2026-10-26T14:00:00Z", "Next shift");

    vi.setSystemTime(new Date("2026-10-26T15:00:00Z"));
    const r = (await nurse.identity.query(api.handoff.report, DAY))!;
    expect(r.changes).toHaveLength(1);
    const texts = r.changes[0].items.map((i) => i.text);
    expect(texts).toEqual(["Changed Jane Doe's code status to DNR", "Just before the end", "At the start"]);
    expect(r.changes[0].items[0]).toMatchObject({ kind: "code_status", tab: "medical", by: "nurse" });
    expect(r.residents.find((x) => x.leadId === leadId)?.changed).toBe(true);
  });

  it("is empty on a quiet shift, and the resident shows as stable", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-26T15:00:00Z"));
    const t = convexTest(schema, modules);
    const { nurse, leadId } = await setup(t);
    const r = (await nurse.identity.query(api.handoff.report, DAY))!;
    expect(r.changes).toEqual([]);
    expect(r.overdueReviews).toEqual([]);
    expect(r.residents).toEqual([expect.objectContaining({ leadId, changed: false, notes: [] })]);
    // Nothing recorded yet, so the row says so instead of being blank
    expect(r.residents[0].safety.allergies.state).toBe("missing");
  });

  it("adds falls and refused doses to the change list", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-26T15:00:00Z"));
    const t = convexTest(schema, modules);
    const { locationId, nurse, leadId } = await setup(t);
    await t.run(async (ctx) => {
      await ctx.db.insert("incidents", {
        leadId, locationId, incidentType: "fall", severity: "high", status: "open", description: "Found on floor",
        createdBy: nurse.userId, incidentDate: "2026-10-26", incidentTime: "09:15",
      });
      const med = await ctx.db.insert("medications", { leadId, name: "Lisinopril", dose: "5mg", route: "oral", frequency: "daily", type: "scheduled", timeWindows: ["morning"], isActive: true });
      await ctx.db.insert("med_administrations", { medicationId: med, leadId, date: "2026-10-26", timeWindow: "morning", status: "refused" });
    });
    const r = (await nurse.identity.query(api.handoff.report, DAY))!;
    const kinds = r.changes[0].items.map((i) => i.kind);
    expect(kinds[0]).toBe("fall");
    expect(kinds).toContain("med_refusal");
    expect(r.changes[0].tone).toBe("critical");
  });
});

describe("overdue reassessments", () => {
  it("moves overdue reviews to their own list with days overdue, and keeps due-soon ones in the watch list", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-26T15:00:00Z"));
    const t = convexTest(schema, modules);
    const { locationId, nurse, leadId } = await setup(t);
    await t.run(async (ctx) => {
      await ctx.db.insert("resident_reviews", { leadId, locationId, kind: "reassessment", dueDate: "2026-10-20", intervalDays: 180, updatedBy: nurse.userId });
      await ctx.db.insert("resident_reviews", { leadId, locationId, kind: "service_plan", dueDate: "2026-11-01", intervalDays: 180, updatedBy: nurse.userId });
    });
    const r = (await nurse.identity.query(api.handoff.report, DAY))!;
    expect(r.overdueReviews).toEqual([expect.objectContaining({ leadId, kind: "reassessment", daysOverdue: 6, dueDate: "2026-10-20" })]);
    expect(r.clinicalWatch.map((c) => c.title)).toEqual(["Service plan review"]);
    // Overdue reviews are not changes
    expect(r.changes).toEqual([]);
  });
});

describe("per-resident handoff notes", () => {
  it("saves an optional note with author and time, and shows it on the handoff and the resident's history", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-26T13:30:00Z"));
    const t = convexTest(schema, modules);
    const { nurse, cna, leadId, otherLoc, make } = await setup(t);
    const target = { date: "2026-10-26", shift: "day" as const, leadId };
    await expect(nurse.identity.mutation(api.handoff.addResidentNote, { ...target, text: "   " })).rejects.toThrow(/Write/);
    await expect(nurse.identity.mutation(api.handoff.addResidentNote, { ...target, text: "x".repeat(281) })).rejects.toThrow(/280/);
    await nurse.identity.mutation(api.handoff.addResidentNote, { ...target, text: "  Family visiting at 3  " });

    const r = (await cna.identity.query(api.handoff.report, DAY))!;
    expect(r.residents[0].notes).toEqual([{ id: expect.any(String), text: "Family visiting at 3", by: "nurse", at: "2026-10-26T13:30:00.000Z" }]);
    expect(await cna.identity.query(api.handoff.notesForResident, { leadId })).toEqual([
      expect.objectContaining({ text: "Family visiting at 3", by: "nurse", date: "2026-10-26", shift: "day" }),
    ]);
    const logs = await t.run((ctx) => ctx.db.query("audit_logs").collect());
    expect(logs.find((l) => l.action === "shift_handoff.resident_note")).toMatchObject({ leadId, userName: "nurse" });

    // Staff at another community can't add notes or read them
    const outsider = await make("out", "nursing", otherLoc);
    await expect(outsider.identity.mutation(api.handoff.addResidentNote, { ...target, text: "Hi" })).rejects.toThrow(/isn't at this community|isn't in your community/);
    expect(await outsider.identity.query(api.handoff.notesForResident, { leadId })).toBeNull();
    expect(await nurse.identity.query(api.handoff.notesForResident, { leadId: "not-an-id" })).toBeNull();
  });
});
