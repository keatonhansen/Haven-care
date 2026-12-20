import { v } from "convex/values";
import { query } from "./_generated/server";
import { getCurrentUser, resolveLocation } from "./locationScope";
import { buildTrends, daysBetweenDates, monthRange, summarize, type WaitSpan } from "./occupancyTrendsLogic";

const STAGES = ["moved_in", "moved_out"] as const;
const WAIT_STATUSES = ["active", "offered", "placed", "removed"] as const;

/** Month-by-month occupancy, move-ins/outs, waitlist and turnover for one community. */
export const trends = query({
  args: { locationId: v.optional(v.id("locations")), today: v.string(), months: v.number() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.today)) return null;
    const months = Math.min(24, Math.max(3, Math.round(args.months)));
    const range = monthRange(args.today, months);
    const start = range[0].start;

    const [rooms, stayGroups, waitGroups, turnovers] = await Promise.all([
      ctx.db.query("rooms").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(2000),
      Promise.all(STAGES.map((s) => ctx.db.query("leads").withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", s)).take(5000))),
      Promise.all(WAIT_STATUSES.map((s) => ctx.db.query("waitlist_entries").withIndex("by_location_and_status", (q) => q.eq("locationId", locationId).eq("status", s)).take(2000))),
      ctx.db.query("turnover_log").withIndex("by_location_and_ended", (q) => q.eq("locationId", locationId).gte("endedOn", start)).take(2000),
    ]);
    const leads = stayGroups.flat();
    const waits: WaitSpan[] = waitGroups.flat().map((w) => {
      const closed = w.status === "placed" || w.status === "removed";
      // Entries closed before close dates were kept can't be timed; count them as closed the day they joined
      return { addedOn: w.addedOn, closedOn: closed ? w.closedOn ?? w.addedOn : undefined, placed: w.status === "placed" && !!w.closedOn };
    });
    const turns = turnovers.map((t) => ({ startedOn: t.startedOn, endedOn: t.endedOn }));
    const points = buildTrends({
      today: args.today, months, apartments: rooms.length,
      stays: leads.map((l) => ({ moveIn: l.moveInDate, moveOut: l.stage === "moved_out" ? l.moveOutDate ?? l.moveInDate : undefined })),
      waits, turnovers: turns,
    });
    const inTurnover = rooms.filter((r) => r.status === "maintenance" && r.turnoverSince);

    return {
      locationId,
      apartments: rooms.length,
      points,
      summary: summarize(points, waits, turns, { start, end: args.today }),
      // Data quality notes shown under the charts so nobody over-reads them
      missingMoveIn: leads.filter((l) => !l.moveInDate).length,
      inTurnoverNow: inTurnover.length,
      longestTurnoverDays: inTurnover.reduce((m, r) => Math.max(m, daysBetweenDates(r.turnoverSince!, args.today)), 0),
    };
  },
});
