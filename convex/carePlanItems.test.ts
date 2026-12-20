import { staffTest as convexTest } from "./staff.testkit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { choiceForShifts, shiftsForChoice, validatePlanItem } from "./careChartingLogic";

describe("care plan item rules", () => {
  it("maps shift choices both ways, including Any shift", () => {
    expect(shiftsForChoice("any")).toEqual(["day", "evening", "night"]);
    expect(shiftsForChoice("night")).toEqual(["night"]);
    expect(choiceForShifts(["day", "evening", "night"])).toBe("any");
    expect(choiceForShifts(["evening"])).toBe("evening");
    expect(choiceForShifts(["day", "evening"])).toBeNull();
  });

  it("requires an intervention and caps field lengths", () => {
    expect(validatePlanItem({ label: "  " })).not.toBeNull();
    expect(validatePlanItem({ label: "Check skin", goal: "x".repeat(501) })).not.toBeNull();
    expect(validatePlanItem({ label: "Check skin", goal: "Skin intact", frequency: "Every shift" })).toBeNull();
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const make = async (subject: string, role: "cna" | "nursing", loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return identity;
  };
  const nurse = await make("nurse", "nursing", locationId);
  const cna = await make("cna", "cna", locationId);
  const leadId = await t.run(async (ctx) => {
    const creator = (await ctx.db.query("users").first())!._id;
    return ctx.db.insert("leads", { firstName: "Jane", lastName: "Doe", stage: "moved_in", unitNumber: "4", locationId, createdBy: creator });
  });
  return { locationId, nurse, cna, leadId, make };
}

afterEach(() => vi.useRealTimers());

describe("care plan shift charting", () => {
  it("puts active items on their shift's list, and Any shift on every shift", async () => {
    const t = convexTest(schema, modules);
    const { nurse, cna, leadId } = await setup(t);
    await nurse.mutation(api.careCharting.addTask, {
      leadId, type: "skin", label: "Check heels for redness", goal: "No pressure injuries", frequency: "Every shift", shifts: shiftsForChoice("any"),
    });
    await nurse.mutation(api.careCharting.addTask, { leadId, type: "behavioral", label: "Redirect when anxious", shifts: ["evening"] });

    for (const shift of ["day", "evening", "night"] as const) {
      const [row] = await cna.query(api.careCharting.shiftBoard, { date: "2026-11-11", shift });
      const labels = row.tasks.map((x) => x.label);
      expect(labels).toContain("Check heels for redness");
      expect(labels.includes("Redirect when anxious")).toBe(shift === "evening");
    }
    const [day] = await cna.query(api.careCharting.shiftBoard, { date: "2026-11-11", shift: "day" });
    expect(day.tasks[0].goal).toBe("No pressure injuries");
  });

  it("drops resolved items from shifts but keeps their history, and can reopen them", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-10T07:00:00Z"));
    const t = convexTest(schema, modules);
    const { nurse, cna, leadId } = await setup(t);
    const id = await nurse.mutation(api.careCharting.addTask, { leadId, type: "mobility", label: "Walk to dining room", shifts: ["day"] });
    await cna.mutation(api.careCharting.chart, { taskId: id, date: "2026-11-10", shift: "day", status: "done" });

    await expect(cna.mutation(api.careCharting.removeTask, { id })).rejects.toThrow();
    await nurse.mutation(api.careCharting.removeTask, { id });

    const [row] = await cna.query(api.careCharting.shiftBoard, { date: "2026-11-11", shift: "day" });
    expect(row.tasks).toHaveLength(0);
    await expect(cna.mutation(api.careCharting.chart, { taskId: id, date: "2026-11-11", shift: "day", status: "done" })).rejects.toThrow();

    const plan = await nurse.query(api.carePlanItems.forResident, { leadId });
    expect(plan!.active).toHaveLength(0);
    expect(plan!.resolved).toHaveLength(1);
    expect(plan!.resolved[0]).toMatchObject({ label: "Walk to dining room", timesCharted: 1, resolvedByName: "nurse" });

    // The shift it was charted on still counts in survey reports
    vi.setSystemTime(new Date("2026-11-12T07:00:00Z"));
    const report = await nurse.query(api.surveyReports.getCareExceptions, { startDate: "2026-11-10", endDate: "2026-11-10", tzOffsetMinutes: 0 });
    expect(report.totals).toMatchObject({ expected: 1, charted: 1 });

    await nurse.mutation(api.carePlanItems.reopen, { id });
    const [again] = await cna.query(api.careCharting.shiftBoard, { date: "2026-11-12", shift: "day" });
    expect(again.tasks.map((x) => x.label)).toEqual(["Walk to dining room"]);
  });

  it("hides the plan from other communities", async () => {
    const t = convexTest(schema, modules);
    const { nurse, leadId, make } = await setup(t);
    await nurse.mutation(api.careCharting.addTask, { leadId, type: "eating", label: "Cut food into small pieces", shifts: ["day"] });
    const otherLoc = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
    const outsider = await make("out", "nursing", otherLoc);
    expect(await outsider.query(api.carePlanItems.forResident, { leadId })).toBeNull();
    await expect(
      outsider.mutation(api.careCharting.addTask, { leadId, type: "skin", label: "Lotion", shifts: ["day"] }),
    ).rejects.toThrow();
  });
});
