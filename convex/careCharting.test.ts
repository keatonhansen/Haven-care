import { staffTest as convexTest } from "./staff.testkit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { classifyCare, shiftAt, shiftBoundaryUtc, validateChart } from "./careChartingLogic";

describe("care charting rules", () => {
  it("puts early-morning hours on the previous day's night shift", () => {
    expect(shiftAt(new Date(2026, 9, 26, 3, 0))).toEqual({ date: "2026-10-25", shift: "night" });
    expect(shiftAt(new Date(2026, 9, 26, 6, 0))).toEqual({ date: "2026-10-26", shift: "day" });
    expect(shiftAt(new Date(2026, 9, 26, 14, 0))).toEqual({ date: "2026-10-26", shift: "evening" });
    expect(shiftAt(new Date(2026, 9, 26, 23, 0))).toEqual({ date: "2026-10-26", shift: "night" });
  });

  it("ends the night shift at 6 AM the next day", () => {
    // UTC offset 0 for simplicity
    expect(new Date(shiftBoundaryUtc("2026-10-26", "night", "end", 0)).toISOString()).toBe("2026-10-27T06:00:00.000Z");
    // Mountain time (UTC-6 in October): 2 PM local = 20:00 UTC
    expect(new Date(shiftBoundaryUtc("2026-10-26", "day", "end", 360)).toISOString()).toBe("2026-10-26T20:00:00.000Z");
  });

  it("only calls care missed an hour after the shift ends", () => {
    const end = Date.UTC(2026, 9, 26, 14);
    expect(classifyCare(null, end, end + 30 * 60_000)).toBe("pending");
    expect(classifyCare(null, end, end + 61 * 60_000)).toBe("missed");
    expect(classifyCare("refused", end, end + 999 * 60_000)).toBe("refused");
  });

  it("requires reasons for refusals and an intake % for meals", () => {
    expect(validateChart("bathing", { status: "refused" })).not.toBeNull();
    expect(validateChart("bathing", { status: "refused", reason: "Declined" })).toBeNull();
    expect(validateChart("meal", { status: "done" })).not.toBeNull();
    expect(validateChart("meal", { status: "done", mealPercent: 30 })).not.toBeNull();
    expect(validateChart("meal", { status: "done", mealPercent: 75 })).toBeNull();
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const make = async (subject: string, role: "cna" | "nursing" | "driver" | undefined, loc?: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, ...(loc ? { locationId: loc } : {}) }));
    return { identity, userId: me!._id };
  };
  const nurse = await make("nurse", "nursing", locationId);
  const cna = await make("cna", "cna", locationId);
  const leadId = await t.run((ctx) =>
    ctx.db.insert("leads", { firstName: "Jane", lastName: "Doe", stage: "moved_in", unitNumber: "12", locationId, createdBy: nurse.userId }),
  );
  return { locationId, nurse, cna, leadId, make };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("care charting backend", () => {
  it("lets a nurse add standard tasks once and a CNA chart them on the board", async () => {
    const t = convexTest(schema, modules);
    const { nurse, cna, leadId } = await setup(t);
    expect(await nurse.identity.mutation(api.careCharting.addDefaultTasks, { leadId })).toBeGreaterThan(0);
    expect(await nurse.identity.mutation(api.careCharting.addDefaultTasks, { leadId })).toBe(0);
    await expect(cna.identity.mutation(api.careCharting.addDefaultTasks, { leadId })).rejects.toThrow();

    const [row] = await cna.identity.query(api.careCharting.shiftBoard, { date: "2026-10-26", shift: "day" });
    const dressing = row.tasks.find((x) => x.type === "dressing")!;
    const breakfast = row.tasks.find((x) => x.label === "Breakfast")!;
    await cna.identity.mutation(api.careCharting.chart, { taskId: dressing._id, date: "2026-10-26", shift: "day", status: "done" });
    await expect(
      cna.identity.mutation(api.careCharting.chart, { taskId: breakfast._id, date: "2026-10-26", shift: "day", status: "done" }),
    ).rejects.toThrow();
    await cna.identity.mutation(api.careCharting.chart, { taskId: breakfast._id, date: "2026-10-26", shift: "day", status: "done", mealPercent: 25 });

    const [after] = await cna.identity.query(api.careCharting.shiftBoard, { date: "2026-10-26", shift: "day" });
    expect(after.tasks.find((x) => x._id === dressing._id)!.chart?.status).toBe("done");
    expect(after.tasks.find((x) => x._id === breakfast._id)!.chart?.mealPercent).toBe(25);
  });

  it("reports missed, refused and poor-intake care to nurses and surveyors", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-26T05:00:00Z"));
    const t = convexTest(schema, modules);
    const { nurse, cna, leadId } = await setup(t);
    const bath = await nurse.identity.mutation(api.careCharting.addTask, { leadId, type: "bathing", label: "Shower", shifts: ["day"] });
    const meal = await nurse.identity.mutation(api.careCharting.addTask, { leadId, type: "meal", label: "Lunch", shifts: ["day"] });
    const dress = await nurse.identity.mutation(api.careCharting.addTask, { leadId, type: "dressing", label: "Dressing", shifts: ["day"] });

    await cna.identity.mutation(api.careCharting.chart, { taskId: bath, date: "2026-10-26", shift: "day", status: "refused", reason: "Resident declined" });
    await cna.identity.mutation(api.careCharting.chart, { taskId: meal, date: "2026-10-26", shift: "day", status: "done", mealPercent: 0 });
    // Dressing never charted. Day shift (UTC offset 0) ends 14:00; jump past the grace hour
    vi.setSystemTime(new Date("2026-10-26T15:30:00Z"));

    const report = await nurse.identity.query(api.surveyReports.getCareExceptions, { startDate: "2026-10-26", endDate: "2026-10-26", tzOffsetMinutes: 0 });
    expect(report.totals).toMatchObject({ expected: 3, missed: 1, refused: 1, poorIntake: 1 });
    expect(report.rows.map((r) => r.outcome).sort()).toEqual(["missed", "poor_intake", "refused"]);
    expect(report.rows.find((r) => r.outcome === "missed")!.taskLabel).toBe("Dressing");

    const recent = await nurse.identity.query(api.careExceptions.recentExceptions, { today: "2026-10-26", tzOffsetMinutes: 0 });
    expect(recent?.rows).toHaveLength(3);
    expect(await cna.identity.query(api.careExceptions.recentExceptions, { today: "2026-10-26", tzOffsetMinutes: 0 })).toBeNull();
    void dress;
  });

  it("doesn't count tasks removed before a shift or added after it", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-26T05:00:00Z"));
    const t = convexTest(schema, modules);
    const { nurse, leadId } = await setup(t);
    const removed = await nurse.identity.mutation(api.careCharting.addTask, { leadId, type: "other", label: "Old task", shifts: ["day"] });
    await nurse.identity.mutation(api.careCharting.removeTask, { id: removed });
    vi.setSystemTime(new Date("2026-10-26T20:00:00Z"));
    await nurse.identity.mutation(api.careCharting.addTask, { leadId, type: "other", label: "New task", shifts: ["day"] });
    vi.setSystemTime(new Date("2026-10-27T20:00:00Z"));

    const report = await nurse.identity.query(api.surveyReports.getCareExceptions, { startDate: "2026-10-26", endDate: "2026-10-26", tzOffsetMinutes: 0 });
    expect(report.totals.expected).toBe(0);
  });

  it("keeps charting inside the community and away from non-caregivers", async () => {
    const t = convexTest(schema, modules);
    const { nurse, leadId, make } = await setup(t);
    const task = await nurse.identity.mutation(api.careCharting.addTask, { leadId, type: "toileting", label: "Toileting", shifts: ["night"] });
    const otherLoc = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
    const outsider = await make("out", "cna", otherLoc);
    const driver = await make("drv", "driver");

    expect(await outsider.identity.query(api.careCharting.shiftBoard, { date: "2026-10-26", shift: "night" })).toHaveLength(0);
    expect(await driver.identity.query(api.careCharting.shiftBoard, { date: "2026-10-26", shift: "night" })).toHaveLength(0);
    await expect(
      outsider.identity.mutation(api.careCharting.chart, { taskId: task, date: "2026-10-26", shift: "night", status: "done" }),
    ).rejects.toThrow();
    await expect(
      driver.identity.mutation(api.careCharting.chart, { taskId: task, date: "2026-10-26", shift: "night", status: "done" }),
    ).rejects.toThrow();
  });
});
