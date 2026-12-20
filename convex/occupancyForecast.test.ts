import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { addDays, buildEvents, buildForecast } from "./occupancyForecastLogic";

const TODAY = "2026-10-26";

describe("forecast events", () => {
  const residentIds = new Set(["r1", "r2", "r3"]);

  it("uses each resident's earliest move-out and ignores non-residents", () => {
    const events = buildEvents({
      today: TODAY, residentIds, arrivals: [],
      departures: [
        { leadId: "r1", name: "Rose", date: "2026-11-30", source: "move_out_notice", apartment: "12" },
        { leadId: "r1", name: "Rose", date: "2026-11-15", source: "discharge_notice" },
        { leadId: "x", name: "Gone", date: "2026-11-01", source: "discharge_notice" },
        { leadId: "r2", name: "Out of window", date: "2027-03-01", source: "move_out_notice" },
      ],
    });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ leadId: "r1", date: "2026-11-15", source: "discharge_notice", apartment: "12" });
  });

  it("moves past-due dates to today and treats uncertain move-ins as possible", () => {
    const events = buildEvents({
      today: TODAY, residentIds,
      departures: [{ leadId: "r3", name: "Late", date: "2026-10-01", source: "move_out_notice" }],
      arrivals: [
        { leadId: "p1", name: "Dated", moveInDate: "2026-11-05" },
        { leadId: "p2", name: "Undated" },
        { leadId: "p3", name: "Overdue", moveInDate: "2026-10-10" },
        { leadId: "r1", name: "Already here", moveInDate: "2026-11-01" },
      ],
    });
    const by = Object.fromEntries(events.map((e) => [e.name, e]));
    expect(by.Late).toMatchObject({ date: TODAY, overdue: true, originalDate: "2026-10-01", certainty: "expected" });
    expect(by.Dated).toMatchObject({ certainty: "expected", overdue: false });
    expect(by.Undated).toMatchObject({ certainty: "possible", date: addDays(TODAY, 30) });
    expect(by.Overdue).toMatchObject({ certainty: "possible", overdue: true, date: TODAY });
    expect(by["Already here"]).toBeUndefined();
  });
});

describe("forecast projection", () => {
  it("projects expected and possible occupancy and finds the lowest point", () => {
    const events = buildEvents({
      today: TODAY, residentIds: new Set(["a", "b", "c", "d"]),
      departures: [
        { leadId: "a", name: "A", date: "2026-11-01", source: "move_out_notice" },
        { leadId: "b", name: "B", date: "2026-11-02", source: "move_out_notice" },
      ],
      arrivals: [{ leadId: "p", name: "P", moveInDate: "2026-12-15" }, { leadId: "q", name: "Q" }],
    });
    const { points, summary } = buildForecast({ today: TODAY, apartments: 5, residentsNow: 4, events });
    expect(points[0]).toMatchObject({ date: TODAY, expected: 4, expectedPct: 80, possible: 4 });
    expect(points[points.length - 1]).toMatchObject({ date: addDays(TODAY, 90), expected: 3, possible: 4 });
    expect(summary.in30).toMatchObject({ expected: 2, expectedPct: 40, possiblePct: 60 });
    expect(summary.lowest).toMatchObject({ date: "2026-11-02", expected: 2, daysAway: 7 });
    expect(summary).toMatchObject({ expectedMoveIns: 1, possibleMoveIns: 1, expectedMoveOuts: 2, overCapacity: false });
  });

  it("flags more possible residents than apartments", () => {
    const events = buildEvents({ today: TODAY, residentIds: new Set(["a"]), departures: [], arrivals: [{ leadId: "p", name: "P" }] });
    expect(buildForecast({ today: TODAY, apartments: 1, residentsNow: 1, events }).summary.overCapacity).toBe(true);
  });
});

describe("forecast query", () => {
  it("combines notices, discharges and approved prospects for the user's community", async () => {
    const t = convexTest(schema, modules);
    const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "St. George", slug: "sg", isActive: true }));
    const ann = t.withIdentity({ subject: "ann", name: "Ann" });
    await ann.mutation(api.users.updateCurrentUser, {});
    await t.run(async (ctx) => {
      const u = (await ctx.db.query("users").first())!;
      await ctx.db.patch(u._id, { role: "admin", locationId });
      const lead = (firstName: string, stage: "moved_in" | "approved", moveInDate?: string) =>
        ctx.db.insert("leads", { firstName, lastName: "T", stage, locationId, createdBy: u._id, moveInDate });
      const rose = await lead("Rose", "moved_in", "2025-01-01");
      const sam = await lead("Sam", "moved_in", "2025-01-01");
      await lead("Paul", "approved", "2026-11-20");
      await lead("Undated", "approved");
      await ctx.db.insert("rooms", { roomNumber: "1", roomType: "studio", status: "occupied", currentLeadId: rose, locationId, noticeGivenOn: "2026-10-01", plannedMoveOut: "2026-11-10" });
      await ctx.db.insert("rooms", { roomNumber: "2", roomType: "studio", status: "occupied", currentLeadId: sam, locationId });
      await ctx.db.insert("rooms", { roomNumber: "3", roomType: "studio", status: "available", locationId });
      await ctx.db.insert("rooms", { roomNumber: "4", roomType: "studio", status: "available", locationId });
      await ctx.db.insert("discharge_notices", {
        leadId: sam, locationId, residentName: "Sam T", reason: "resident_choice", reasonDetails: "Moving closer to family",
        noticeDate: "2026-10-20", effectiveDate: "2026-12-01", deliveryMethod: "hand", deliveredTo: "Sam", ombudsmanContact: "x",
        status: "active", createdById: u._id, createdByName: "Ann",
      });
    });

    const res = (await ann.query(api.occupancyForecast.forecast, { today: TODAY }))!;
    expect(res).toMatchObject({ apartments: 4, residentsNow: 2 });
    expect(res.events.map((e) => [e.name, e.kind, e.certainty])).toEqual([
      ["Rose T", "move_out", "expected"],
      ["Paul T", "move_in", "expected"],
      ["Undated T", "move_in", "possible"],
      ["Sam T", "move_out", "expected"],
    ]);
    expect(res.events[0].apartment).toBe("1");
    expect(res.summary.in90).toMatchObject({ expected: 1, expectedPct: 25, possiblePct: 50 });
  });
});
