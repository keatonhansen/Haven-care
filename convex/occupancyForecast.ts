import { v } from "convex/values";
import { query } from "./_generated/server";
import { getCurrentUser, resolveLocation } from "./locationScope";
import { buildEvents, buildForecast, toDay } from "./occupancyForecastLogic";

const fullName = (l: { firstName: string; lastName: string }) => `${l.firstName} ${l.lastName}`.trim();

/** 90-day occupancy projection from move-out notices, discharge notices, planned move-ins and approved prospects. */
export const forecast = query({
  args: { locationId: v.optional(v.id("locations")), today: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.today)) return null;
    const today = args.today;

    const [rooms, inHouse, approved, discharges] = await Promise.all([
      ctx.db.query("rooms").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(2000),
      ctx.db.query("leads").withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "moved_in")).take(5000),
      ctx.db.query("leads").withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "approved")).take(1000),
      ctx.db.query("discharge_notices").withIndex("by_status", (q) => q.eq("status", "active")).take(1000),
    ]);

    // Same rule as the history charts: a resident counts once their move-in date has passed
    const current = inHouse.filter((l) => { const d = toDay(l.moveInDate); return !!d && d <= today; });
    const residentIds = new Set<string>(current.map((l) => l._id));
    const roomFor = new Map<string, string>();
    for (const r of rooms) {
      if (r.currentLeadId) roomFor.set(r.currentLeadId, r.roomNumber);
      if (r.holdLeadId) roomFor.set(r.holdLeadId, r.roomNumber);
    }
    const names = new Map<string, string>(inHouse.map((l) => [l._id, fullName(l)]));

    const departures = [
      ...rooms.filter((r) => r.currentLeadId && r.plannedMoveOut).map((r) => ({
        leadId: r.currentLeadId!, name: names.get(r.currentLeadId!) ?? "Resident", date: r.plannedMoveOut!, source: "move_out_notice" as const, apartment: r.roomNumber,
      })),
      ...discharges.filter((d) => residentIds.has(d.leadId)).map((d) => ({
        leadId: d.leadId, name: d.residentName, date: d.effectiveDate, source: "discharge_notice" as const, apartment: roomFor.get(d.leadId),
      })),
    ];
    // Future-dated moved-in residents and approved prospects are both arrivals
    const arrivals = [...inHouse.filter((l) => !residentIds.has(l._id)), ...approved].map((l) => ({
      leadId: l._id, name: fullName(l), moveInDate: l.moveInDate, apartment: roomFor.get(l._id) ?? l.unitNumber,
    }));

    const events = buildEvents({ today, residentIds, departures, arrivals });
    const { points, summary } = buildForecast({ today, apartments: rooms.length, residentsNow: current.length, events });
    return { locationId, apartments: rooms.length, residentsNow: current.length, points, summary, events: events.slice(0, 100), totalEvents: events.length };
  },
});
