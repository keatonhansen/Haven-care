import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import {
  drillLevel, pestLevel, pmLevel, surveyMap, transportLevel, validateRange, waterLevel, withTaskStatus,
} from "./maintOverviewLogic";
import type { PmInput, SurveyInput } from "./maintOverviewLogic";

const TODAY = "2026-05-15";
const NOW = Date.parse("2026-05-15T18:00:00Z");
const task = (over: Partial<PmInput>): PmInput => ({ key: "k", name: "Task", group: "hvac", days: 30, months: null, source: null, lastDay: "2026-05-01", ...over });

describe("survey map rules", () => {
  it("rates PM groups red when overdue and amber when due soon or never done", () => {
    expect(pmLevel(withTaskStatus([task({})], TODAY)).level).toBe("green");
    expect(pmLevel(withTaskStatus([task({ lastDay: "2026-04-01" })], TODAY))).toMatchObject({ level: "red", detail: "1 overdue" });
    expect(pmLevel(withTaskStatus([task({ lastDay: null })], TODAY)).level).toBe("amber");
    expect(pmLevel(withTaskStatus([task({ lastDay: "2026-04-17" })], TODAY)).level).toBe("amber");
    // Out of season tasks never count against the group
    expect(pmLevel(withTaskStatus([task({ lastDay: null, months: [11, 12, 1, 2, 3] })], TODAY)).level).toBe("green");
  });

  it("needs a hot water check every week, all in range", () => {
    const ok = { readingAt: "2026-05-13T15:00:00Z", area: "Rm 1", tempF: 112, inRange: true };
    expect(waterLevel([ok], NOW).level).toBe("green");
    expect(waterLevel([{ ...ok, readingAt: "2026-05-01T15:00:00Z" }], NOW).level).toBe("red");
    const hot = { ...ok, readingAt: "2026-05-02T15:00:00Z", tempF: 126, inRange: false };
    expect(waterLevel([ok, hot], NOW)).toMatchObject({ level: "amber", problems: ["Rm 1: 126 °F"] });
  });

  it("flags a shift missed last quarter but not this quarter's remaining shifts", () => {
    const q1 = ["day", "evening", "night"].map((shift) => ({ drillType: "fire", drillDate: "2026-02-10", shift }));
    expect(drillLevel(q1, TODAY).level).toBe("green");
    expect(drillLevel(q1.slice(0, 2), TODAY)).toMatchObject({ level: "red", problems: ["night shift, Q1"] });
  });

  it("checks pest licenses", () => {
    expect(pestLevel([], TODAY).level).toBe("red");
    expect(pestLevel([{ name: "A", licenseExpires: "2027-01-01" }], TODAY).level).toBe("green");
    expect(pestLevel([{ name: "A", licenseExpires: "2026-06-01" }], TODAY).level).toBe("amber");
    expect(pestLevel([{ name: "A", licenseExpires: "2026-05-01" }], TODAY).level).toBe("red");
  });

  it("uses only each driver's newest training", () => {
    const old = { staffId: "s1", staffName: "Sam", date: "2025-01-01", approvedAt: "x", expires: "2026-01-01" };
    const renewed = { ...old, date: "2026-01-02", expires: "2027-01-02" };
    expect(transportLevel([], [old], TODAY).level).toBe("amber");
    expect(transportLevel([], [old, renewed], TODAY).level).toBe("green");
    expect(transportLevel([], [{ ...renewed, approvedAt: undefined }], TODAY).problems).toEqual(["Sam: training awaiting approval"]);
    const bus = { name: "Bus", lastInspection: { date: "2026-05-14", passed: false }, nextDue: null, currentMiles: null };
    expect(transportLevel([bus], [], TODAY)).toMatchObject({ level: "red", problems: ["Bus: failed last inspection"] });
  });

  it("builds every requirement in rule order", () => {
    const input: SurveyInput = { today: TODAY, nowMs: NOW, tasks: [], water: [], drills: [], providers: [], vehicles: [], trainings: [] };
    const map = surveyMap(input);
    expect(map.map((r) => r.key)).toEqual(["repair", "fire", "ext", "elec", "hvac", "pest", "water", "drills", "laundry", "transport"]);
    expect(map.find((r) => r.key === "water")?.level).toBe("red");
    expect(map.find((r) => r.key === "hvac")?.level).toBe("green");
  });

  it("validates the records date range", () => {
    expect(validateRange("2026-01-01", "2026-05-01")).toBeNull();
    expect(validateRange("2026-05-02", "2026-05-01")).toMatch(/before/);
    expect(validateRange("2024-01-01", "2026-05-01")).toMatch(/year/);
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const otherLocation = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role: "maintenance", locationId: loc }));
    return { identity, id: me!._id };
  };
  return { locationId, otherLocation, tech: await make("tech", locationId), outsider: await make("out", otherLocation) };
}

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

describe("maintenance records", () => {
  it("combines record types in a date range, newest first, for the viewer's community only", async () => {
    const t = convexTest(schema, modules);
    const { locationId, tech, outsider } = await setup(t);
    const api_ = tech.identity;
    await api_.mutation(api.pmSchedule.logTask, { locationId, taskKey: "fdoor", doneOn: daysAgo(5), note: "All latch" });
    await api_.mutation(api.maintBudget.logExpense, { locationId, date: daysAgo(2), category: "hvac", description: "Filters", amountCents: 4599 });
    await api_.mutation(api.pmSchedule.logTask, { locationId, taskKey: "fext", doneOn: daysAgo(60) });
    await t.run((ctx) => ctx.db.insert("work_orders", {
      locationId, orderType: "plumbing", priority: "urgent", description: "Leak", status: "completed",
      completedAt: new Date(Date.now() - 86_400_000).toISOString(), createdBy: tech.id,
    }));

    const from = daysAgo(30);
    const to = daysAgo(0);
    const args = { from, to, startIso: `${from}T00:00:00.000Z`, endIso: `${to}T23:59:59.999Z`, kinds: ["work_order", "pm", "expense"] as ("work_order" | "pm" | "expense")[] };
    const mine = await api_.query(api.maintOverview.records, { locationId, ...args });
    expect(mine.rows.map((r) => r.kind)).toEqual(["work_order", "expense", "pm"]);
    expect(mine.rows[1].title).toBe("$45.99, HVAC");
    expect(mine.rows[0].flagged).toBe(true);

    const onlyPm = await api_.query(api.maintOverview.records, { locationId, ...args, kinds: ["pm"] });
    expect(onlyPm.rows).toHaveLength(1);

    const theirs = await outsider.identity.query(api.maintOverview.records, { locationId, ...args });
    expect(theirs).toMatchObject({ rows: [], error: expect.stringMatching(/access/) });
  });

  it("returns open work orders, poor ratings and units not ready on the overview", async () => {
    const t = convexTest(schema, modules);
    const { locationId, tech } = await setup(t);
    await t.run(async (ctx) => {
      await ctx.db.insert("work_orders", { locationId, orderType: "general", priority: "normal", description: "Paint", status: "open", createdBy: tech.id });
      await ctx.db.insert("work_orders", { locationId, orderType: "hvac", priority: "urgent", description: "No heat", status: "in_progress", createdBy: tech.id });
      await ctx.db.insert("work_orders", { locationId, orderType: "hvac", priority: "urgent", description: "Done", status: "completed", createdBy: tech.id });
      await ctx.db.insert("rooms", { roomNumber: "104", roomType: "studio", status: "maintenance", turnoverSince: daysAgo(3), locationId });
    });
    const vendorId = await tech.identity.mutation(api.vendors.create, { name: "ABC", category: "hvac" });
    await tech.identity.mutation(api.vendorReviews.add, { vendorId, locationId, visitDate: daysAgo(1), rating: "poor", notes: "Late" });

    const data = await tech.identity.query(api.maintOverview.overview, { locationId, today: daysAgo(0) });
    if (!data || data.locationId === null) throw new Error("expected data");
    expect(data.workOrders.map((o) => o.description)).toEqual(["No heat", "Paint"]);
    expect(data.units).toMatchObject([{ roomNumber: "104", done: 0 }]);
    expect(data.poorReviews.map((r) => r.notes)).toEqual(["Late"]);
  });
});
