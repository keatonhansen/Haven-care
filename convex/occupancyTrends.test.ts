import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { buildTrends, monthRange, summarize } from "./occupancyTrendsLogic";

describe("occupancy trend math", () => {
  it("builds month ranges that end today and cross years", () => {
    const r = monthRange("2026-02-10", 3);
    expect(r.map((m) => m.month)).toEqual(["2025-12", "2026-01", "2026-02"]);
    expect(r[0]).toMatchObject({ start: "2025-12-01", end: "2025-12-31", label: "Dec '25" });
    expect(r[2].end).toBe("2026-02-10");
  });

  it("counts residents, flows, waitlist and averages per month", () => {
    const waits = [
      { addedOn: "2026-07-01", closedOn: "2026-08-11", placed: true }, // 41 days
      { addedOn: "2026-08-01", closedOn: "2026-08-21", placed: true }, // 20 days
      { addedOn: "2026-08-15", closedOn: undefined, placed: false },
      { addedOn: "2026-07-10", closedOn: "2026-09-05", placed: false }, // removed, not a placement
    ];
    const turnovers = [{ startedOn: "2026-08-01", endedOn: "2026-08-15" }];
    const points = buildTrends({
      today: "2026-09-20", months: 3, apartments: 4,
      stays: [
        { moveIn: "2025-01-01" },
        { moveIn: "2026-08-11" },
        { moveIn: "2026-01-01", moveOut: "2026-09-02" },
        { moveIn: undefined },
      ],
      waits, turnovers,
    });
    const [jul, aug, sep] = points;
    expect(jul).toMatchObject({ residents: 2, occupancyPct: 50, vacancies: 2, waitlist: 2, placements: 0 });
    expect(aug).toMatchObject({ residents: 3, moveIns: 1, placements: 2, avgPlacementDays: 30.5, turnovers: 1, avgTurnoverDays: 14, waitlist: 2 });
    expect(sep).toMatchObject({ residents: 2, moveOuts: 1, waitlist: 1, avgTurnoverDays: null });

    const sum = summarize(points, waits, turnovers, { start: "2026-07-01", end: "2026-09-20" });
    expect(sum).toMatchObject({ occupancyPct: 50, occupancyChange: 0, moveIns: 1, moveOuts: 1, waitlistNow: 1, placements: 2, avgTurnoverDays: 14 });
  });

  it("handles a community with no apartments", () => {
    const [p] = buildTrends({ today: "2026-09-20", months: 1, apartments: 0, stays: [{ moveIn: "2026-01-01" }], waits: [], turnovers: [] });
    expect(p.occupancyPct).toBeNull();
  });
});

describe("occupancy history recording", () => {
  it("logs turnover length, waitlist close dates and move-out dates", async () => {
    const t = convexTest(schema, modules);
    const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "St. George", slug: "sg", isActive: true }));
    const ann = t.withIdentity({ subject: "ann", name: "Ann" });
    await ann.mutation(api.users.updateCurrentUser, {});
    const { lead, room } = await t.run(async (ctx) => {
      const u = (await ctx.db.query("users").first())!;
      await ctx.db.patch(u._id, { role: "admin", locationId });
      const lead = await ctx.db.insert("leads", { firstName: "Ray", lastName: "Nel", stage: "approved", locationId, createdBy: u._id });
      const room = await ctx.db.insert("rooms", { roomNumber: "9", roomType: "studio", status: "maintenance", turnoverSince: "2026-01-01", locationId });
      return { lead, room };
    });
    const entry = await ann.mutation(api.waitlist.add, { leadId: lead, roomTypes: [], wings: [] });
    await ann.mutation(api.rooms.setStatus, { roomId: room, status: "available" });
    await ann.mutation(api.waitlist.offer, { id: entry, roomId: room, holdUntil: "2099-01-01" });
    await ann.mutation(api.leads.updateStage, { id: lead, stage: "moved_in", moveInDate: "2026-02-01" });
    await ann.mutation(api.leads.updateStage, { id: lead, stage: "moved_out" });

    const state = await t.run(async (ctx) => ({
      log: await ctx.db.query("turnover_log").collect(),
      entry: await ctx.db.get(entry),
      lead: await ctx.db.get(lead),
    }));
    expect(state.log).toHaveLength(1);
    expect(state.log[0].startedOn).toBe("2026-01-01");
    expect(state.entry).toMatchObject({ status: "placed" });
    expect(state.entry?.closedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(state.lead?.moveOutDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const today = new Date().toISOString().slice(0, 10);
    const trends = (await ann.query(api.occupancyTrends.trends, { today, months: 6 }))!;
    expect(trends.points).toHaveLength(6);
    expect(trends.summary.placements).toBe(1);
    expect(trends.summary.turnovers).toBe(1);
  });
});
