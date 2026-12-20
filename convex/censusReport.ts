import { v } from "convex/values";
import { query } from "./_generated/server";
import type { Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, getCurrentUser, isCorporate, resolveLocation } from "./locationScope";
import { monthBounds, monthSummary } from "./censusReportLogic";
import { daysBetweenDates, type WaitSpan } from "./occupancyTrendsLogic";

const STAGES = ["moved_in", "moved_out"] as const;
const WAIT_STATUSES = ["active", "offered", "placed", "removed"] as const;
const day = (s: string | undefined) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : undefined);
const within = (d: string | undefined, start: string, end: string) => !!d && d >= start && d <= end;

/** Communities the current user can print a census report for. */
export const communities = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return [];
    const all = await ctx.db.query("locations").take(200);
    return all
      .filter((l) => l.isActive !== false && canAccessLocation(user, l._id))
      .map((l) => ({ _id: l._id, name: l.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

/** One community's census for a calendar month: occupancy, move-ins/outs, waitlist and turnover. */
export const monthly = query({
  args: { locationId: v.optional(v.id("locations")), month: v.string(), today: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return null;
    const bounds = monthBounds(args.month, args.today);
    if (!bounds) return null;
    const { start, end } = bounds;

    const [location, rooms, stayGroups, waitGroups, turnovers] = await Promise.all([
      ctx.db.get(locationId),
      ctx.db.query("rooms").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(2000),
      Promise.all(STAGES.map((s) => ctx.db.query("leads").withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", s)).take(5000))),
      Promise.all(WAIT_STATUSES.map((s) => ctx.db.query("waitlist_entries").withIndex("by_location_and_status", (q) => q.eq("locationId", locationId).eq("status", s)).take(2000))),
      ctx.db.query("turnover_log").withIndex("by_location_and_ended", (q) => q.eq("locationId", locationId).gte("endedOn", start).lte("endedOn", end)).take(500),
    ]);
    const leads = stayGroups.flat();
    const waitEntries = waitGroups.flat();
    // Same rules as the Trends tab so both show the same numbers
    const waits: WaitSpan[] = waitEntries.map((w) => {
      const closed = w.status === "placed" || w.status === "removed";
      return { addedOn: w.addedOn, closedOn: closed ? w.closedOn ?? w.addedOn : undefined, placed: w.status === "placed" && !!w.closedOn };
    });
    const stays = leads.map((l) => ({ moveIn: l.moveInDate, moveOut: l.stage === "moved_out" ? l.moveOutDate ?? l.moveInDate : undefined }));
    const summary = monthSummary({ start, end, apartments: rooms.length, stays, waits, turnovers });

    const roomOf = new Map<Id<"leads">, string>();
    for (const r of rooms) if (r.currentLeadId) roomOf.set(r.currentLeadId, r.roomNumber);
    const roomNumber = new Map(rooms.map((r) => [r._id, r.roomNumber]));
    const name = (l: { firstName: string; lastName: string }) => `${l.firstName} ${l.lastName}`.trim();

    const moveIns = leads
      .filter((l) => within(day(l.moveInDate), start, end))
      .map((l) => ({ name: name(l), date: day(l.moveInDate)!, apartment: roomOf.get(l._id) ?? l.unitNumber ?? null, careLevel: l.careLevel ?? null }));
    const moveOuts = leads
      .filter((l) => l.stage === "moved_out" && within(day(l.moveOutDate ?? l.moveInDate), start, end))
      .map((l) => {
        const out = day(l.moveOutDate ?? l.moveInDate)!;
        const moveIn = day(l.moveInDate);
        return { name: name(l), date: out, apartment: l.unitNumber ?? null, stayDays: moveIn ? Math.max(0, daysBetweenDates(moveIn, out)) : null };
      });

    // Waitlist people: only load names for the entries the report lists
    const listed = waitEntries.filter((w) => w.status === "active" || w.status === "offered" || (w.status === "placed" && within(w.closedOn, start, end)));
    const waitLeads = await Promise.all(listed.slice(0, 200).map((w) => ctx.db.get(w.leadId)));
    const waitlist = listed.slice(0, 200).map((w, i) => ({
      name: waitLeads[i] ? name(waitLeads[i]) : "Unknown",
      status: w.status,
      addedOn: w.addedOn,
      closedOn: w.closedOn ?? null,
      rank: w.rank,
      roomTypes: w.roomTypes,
    })).sort((a, b) => (a.status === "placed" ? 1 : 0) - (b.status === "placed" ? 1 : 0) || a.rank - b.rank);

    const turnoverRows = turnovers.map((t) => ({ apartment: roomNumber.get(t.roomId) ?? "—", startedOn: t.startedOn, endedOn: t.endedOn }));
    const sortByDate = <T extends { date: string }>(xs: T[]) => xs.sort((a, b) => a.date.localeCompare(b.date));

    return {
      locationId,
      locationName: location?.name ?? "Community",
      month: args.month,
      ...bounds,
      apartments: rooms.length,
      summary,
      moveIns: sortByDate(moveIns),
      moveOuts: sortByDate(moveOuts),
      waitlist,
      turnovers: turnoverRows.sort((a, b) => a.endedOn.localeCompare(b.endedOn)),
      missingMoveIn: leads.filter((l) => !day(l.moveInDate)).length,
      canPrintAll: isCorporate(user),
    };
  },
});
