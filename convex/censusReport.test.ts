import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { monthBounds, monthSummary, recentMonths } from "./censusReportLogic";

describe("census month math", () => {
  it("bounds months, caps the current month at today and rejects future or bad months", () => {
    expect(monthBounds("2026-09", "2026-10-26")).toEqual({ start: "2026-09-01", end: "2026-09-30", isPartial: false, label: "September 2026" });
    expect(monthBounds("2026-02", "2026-10-26")?.end).toBe("2026-02-28");
    expect(monthBounds("2026-10", "2026-10-26")).toMatchObject({ end: "2026-10-26", isPartial: true });
    expect(monthBounds("2026-11", "2026-10-26")).toBeNull();
    expect(monthBounds("2026-13", "2026-10-26")).toBeNull();
    expect(recentMonths("2026-01-15", 3)).toEqual(["2026-01", "2025-12", "2025-11"]);
  });

  it("summarizes opening/closing occupancy, flows, waitlist and turnover", () => {
    const s = monthSummary({
      start: "2026-09-01", end: "2026-09-30", apartments: 4,
      stays: [
        { moveIn: "2025-01-01" },
        { moveIn: "2026-09-10" },
        { moveIn: "2026-01-01", moveOut: "2026-09-20" },
      ],
      waits: [
        { addedOn: "2026-08-01", closedOn: "2026-09-10", placed: true },
        { addedOn: "2026-09-05", placed: false },
      ],
      turnovers: [{ startedOn: "2026-09-01", endedOn: "2026-09-08" }, { startedOn: "2026-09-10", endedOn: "2026-09-21" }],
    });
    expect(s).toMatchObject({
      openingResidents: 2, openingPct: 50, closingResidents: 2, closingPct: 50, vacancies: 2,
      moveIns: 1, moveOuts: 1, netChange: 0, waitlistEnd: 1, waitlistAdded: 1,
      placements: 1, avgPlacementDays: 40, turnovers: 2, avgTurnoverDays: 9, longestTurnoverDays: 11,
    });
  });
});

describe("census report query", () => {
  async function setup(role: "admin" | "corporate") {
    const t = convexTest(schema, modules);
    const [a, b] = await t.run(async (ctx) => [
      await ctx.db.insert("locations", { name: "St. George", slug: "sg", isActive: true }),
      await ctx.db.insert("locations", { name: "Cedar City", slug: "cc", isActive: true }),
    ]);
    const ann = t.withIdentity({ subject: "ann", name: "Ann" });
    await ann.mutation(api.users.updateCurrentUser, {});
    await t.run(async (ctx) => {
      const u = (await ctx.db.query("users").first())!;
      await ctx.db.patch(u._id, { role, locationId: role === "admin" ? a : undefined });
      const rose = await ctx.db.insert("leads", { firstName: "Rose", lastName: "Hill", stage: "moved_in", moveInDate: "2026-09-12", careLevel: "Level 2", locationId: a, createdBy: u._id });
      await ctx.db.insert("leads", { firstName: "Old", lastName: "Timer", stage: "moved_out", moveInDate: "2026-01-01", moveOutDate: "2026-09-21", unitNumber: "4", locationId: a, createdBy: u._id });
      await ctx.db.insert("leads", { firstName: "Other", lastName: "Place", stage: "moved_in", moveInDate: "2026-09-02", locationId: b, createdBy: u._id });
      const room = await ctx.db.insert("rooms", { roomNumber: "7", roomType: "studio", status: "occupied", currentLeadId: rose, locationId: a });
      await ctx.db.insert("rooms", { roomNumber: "8", roomType: "studio", status: "available", locationId: a });
      await ctx.db.insert("turnover_log", { roomId: room, locationId: a, startedOn: "2026-09-01", endedOn: "2026-09-10" });
    });
    return { ann, a, b };
  }

  it("lists move-ins, move-outs and turnover for the user's community only", async () => {
    const { ann, b } = await setup("admin");
    const r = (await ann.query(api.censusReport.monthly, { month: "2026-09", today: "2026-10-26" }))!;
    expect(r).toMatchObject({ locationName: "St. George", apartments: 2, canPrintAll: false, isPartial: false });
    expect(r.moveIns).toEqual([{ name: "Rose Hill", date: "2026-09-12", apartment: "7", careLevel: "Level 2" }]);
    expect(r.moveOuts).toEqual([{ name: "Old Timer", date: "2026-09-21", apartment: "4", stayDays: 263 }]);
    expect(r.turnovers).toEqual([{ apartment: "7", startedOn: "2026-09-01", endedOn: "2026-09-10" }]);
    expect(r.summary).toMatchObject({ openingResidents: 1, closingResidents: 1, closingPct: 50, avgTurnoverDays: 9 });
    // Another community is off-limits
    expect(await ann.query(api.censusReport.monthly, { locationId: b, month: "2026-09", today: "2026-10-26" })).toBeNull();
    expect(await ann.query(api.censusReport.communities, {})).toHaveLength(1);
  });

  it("lets corporate users report on every community", async () => {
    const { ann, b } = await setup("corporate");
    expect(await ann.query(api.censusReport.communities, {})).toHaveLength(2);
    const r = (await ann.query(api.censusReport.monthly, { locationId: b, month: "2026-09", today: "2026-10-26" }))!;
    expect(r).toMatchObject({ locationName: "Cedar City", canPrintAll: true });
    expect(r.moveIns.map((m) => m.name)).toEqual(["Other Place"]);
  });
});
