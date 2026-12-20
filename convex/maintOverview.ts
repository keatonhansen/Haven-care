import { query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";
import { isDay } from "./maintenanceAccess.ts";
import { loadScheduleRows } from "./pmSchedule.ts";
import { vehicleSummary } from "./vehicles.ts";
import { checklistProgress } from "./turnoverLogic.ts";
import { findChecklist } from "./turnover.ts";
import { MAX_PROVIDERS, ACTIVITY_LABEL } from "./pestControlLogic.ts";
import { LOG_LABEL, MAX_VEHICLES } from "./vehiclesLogic.ts";
import { ORDER_TYPE_LABELS } from "./workOrders.ts";
import { CATEGORY_LABEL, isBudgetCategory } from "./maintBudgetLogic.ts";
import { RATING_LABEL, poorCutoff } from "./vendorReviewLogic.ts";
import { PER_KIND_LIMIT, RECORD_KINDS, WATER_LOOKBACK_DAYS, money, validateRange } from "./maintOverviewLogic.ts";
import type { RecordKind } from "./maintOverviewLogic.ts";

const MAX_OPEN = 200;
const MAX_ROOMS = 500;
const DAY_MS = 86_400_000;

async function openWorkOrders(ctx: QueryCtx, locationId: Id<"locations">) {
  const byStatus = (status: "open" | "in_progress") =>
    ctx.db
      .query("work_orders")
      .withIndex("by_location_and_status_and_completed", (q) => q.eq("locationId", locationId).eq("status", status))
      .take(MAX_OPEN);
  const [open, active] = await Promise.all([byStatus("open"), byStatus("in_progress")]);
  return [...open, ...active];
}

/** Apartments in Turnover that aren't ready yet. */
async function unitsNotReady(ctx: QueryCtx, locationId: Id<"locations">) {
  const rooms = await ctx.db.query("rooms").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(MAX_ROOMS);
  const turning = rooms.filter((r) => r.status === "maintenance");
  const lists = await Promise.all(turning.map((r) => findChecklist(ctx, r)));
  return turning
    .map((r, i) => ({ roomId: r._id, roomNumber: r.roomNumber, readyOn: r.readyOn ?? null, turnoverSince: r.turnoverSince ?? r.statusChangedOn ?? null, ...checklistProgress(lists[i]?.steps) }))
    .filter((u) => !u.ready)
    .sort((a, b) => a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true }));
}

/**
 * Everything the overview and survey map need for one community. Status is worked out on the
 * frontend against the viewer's local day, using maintOverviewLogic.
 */
export const overview = query({
  args: { locationId: v.optional(v.id("locations")), today: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId || !isDay(args.today)) return { locationId: null } as const;

    const sinceIso = new Date(Date.now() - WATER_LOOKBACK_DAYS * DAY_MS).toISOString();
    const lastYear = `${Number(args.today.slice(0, 4)) - 1}-01-01`;
    const [schedule, orders, units, water, drills, providers, vehicles, trainings, poor] = await Promise.all([
      loadScheduleRows(ctx, locationId, args.today),
      openWorkOrders(ctx, locationId),
      unitsNotReady(ctx, locationId),
      ctx.db.query("water_temps").withIndex("by_location_and_reading", (q) => q.eq("locationId", locationId).gte("readingAt", sinceIso)).order("desc").take(300),
      ctx.db.query("fire_drills").withIndex("by_location_and_date", (q) => q.eq("locationId", locationId).gte("drillDate", lastYear)).take(200),
      ctx.db.query("pest_providers").withIndex("by_location_and_active", (q) => q.eq("locationId", locationId).eq("active", true)).take(MAX_PROVIDERS),
      ctx.db.query("vehicles").withIndex("by_location_and_active", (q) => q.eq("locationId", locationId).eq("active", true)).take(MAX_VEHICLES),
      ctx.db.query("driver_trainings").withIndex("by_location_and_date", (q) => q.eq("locationId", locationId)).order("desc").take(200),
      ctx.db.query("vendor_reviews").withIndex("by_location_and_rating_and_date", (q) => q.eq("locationId", locationId).eq("rating", "poor").gte("visitDate", poorCutoff(args.today))).order("desc").take(20),
    ]);
    const summaries = await Promise.all(vehicles.map((x) => vehicleSummary(ctx, x)));
    const location = await ctx.db.get("locations", locationId);

    return {
      locationId,
      locationName: location?.name ?? "Community",
      tasks: schedule.tasks,
      workOrders: orders
        .map((o) => ({
          _id: o._id, description: o.description, priority: o.priority, status: o.status, orderType: o.orderType,
          where: o.unitNumber ? `Apt ${o.unitNumber}` : o.location ?? null, dueDate: o.dueDate ?? null, createdAt: o._creationTime,
        }))
        .sort((a, b) => Number(b.priority === "urgent") - Number(a.priority === "urgent") || a.createdAt - b.createdAt),
      units,
      water: water.map((w) => ({ readingAt: w.readingAt, area: w.area, tempF: w.tempF, inRange: w.inRange, actionTaken: w.actionTaken ?? null })),
      drills: drills.map((d) => ({ drillType: d.drillType, drillDate: d.drillDate, shift: d.shift })),
      providers: providers.map((p) => ({ name: p.name, company: p.company, licenseExpires: p.licenseExpires })),
      vehicles: summaries.map((s) => ({
        name: s.name,
        lastInspection: s.lastInspection ? { date: s.lastInspection.date, passed: s.lastInspection.passed } : null,
        nextDue: s.nextDue, currentMiles: s.currentMiles,
      })),
      trainings: trainings.map((t) => ({ staffId: t.staffId, staffName: t.staffName, date: t.date, approvedAt: t.approvedAt, expires: t.expires })),
      poorReviews: poor.map((r) => ({ _id: r._id, vendorName: r.vendorName, visitDate: r.visitDate, notes: r.notes ?? null })),
    };
  },
});

export type MaintRecord = {
  id: string;
  kind: RecordKind;
  /** YYYY-MM-DD, or an ISO instant (hot water, work orders) the page shows in local time */
  when: string;
  title: string;
  detail: string;
  by: string;
  flagged: boolean;
};

const recordKind = v.union(...RECORD_KINDS.map((k) => v.literal(k)));

/**
 * Finished maintenance records of every type in a date range. `from`/`to` are the viewer's calendar
 * days; `startIso`/`endIso` are the same range as instants, for logs stored as timestamps.
 */
export const records = query({
  args: {
    locationId: v.optional(v.id("locations")),
    from: v.string(),
    to: v.string(),
    startIso: v.string(),
    endIso: v.string(),
    kinds: v.array(recordKind),
  },
  handler: async (ctx, args): Promise<{ rows: MaintRecord[]; truncated: RecordKind[]; error: string | null }> => {
    const user = await getCurrentUser(ctx);
    if (!user) return { rows: [], truncated: [], error: null };
    const err = validateRange(args.from, args.to);
    if (err) return { rows: [], truncated: [], error: err };
    if (Number.isNaN(Date.parse(args.startIso)) || Number.isNaN(Date.parse(args.endIso))) return { rows: [], truncated: [], error: "Pick a start and end date" };
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return { rows: [], truncated: [], error: "You don't have access to that community" };

    const want = new Set(args.kinds);
    const truncated: RecordKind[] = [];
    const take = async <T,>(kind: RecordKind, load: () => Promise<T[]>): Promise<T[]> => {
      if (!want.has(kind)) return [];
      const rows = await load();
      if (rows.length > PER_KIND_LIMIT) truncated.push(kind);
      return rows.slice(0, PER_KIND_LIMIT);
    };
    const n = PER_KIND_LIMIT + 1;
    const { from, to, startIso, endIso } = args;

    const [orders, pm, water, pest, drills, vlogs, reviews, expenses] = await Promise.all([
      take("work_order", () => ctx.db.query("work_orders").withIndex("by_location_and_status_and_completed", (q) => q.eq("locationId", locationId).eq("status", "completed").gte("completedAt", startIso).lte("completedAt", endIso)).order("desc").take(n)),
      take("pm", () => ctx.db.query("pm_logs").withIndex("by_location_and_date", (q) => q.eq("locationId", locationId).gte("doneOn", from).lte("doneOn", to)).order("desc").take(n)),
      take("water", () => ctx.db.query("water_temps").withIndex("by_location_and_reading", (q) => q.eq("locationId", locationId).gte("readingAt", startIso).lte("readingAt", endIso)).order("desc").take(n)),
      take("pest", () => ctx.db.query("pest_visits").withIndex("by_location_and_date", (q) => q.eq("locationId", locationId).gte("serviceDate", from).lte("serviceDate", to)).order("desc").take(n)),
      take("drill", () => ctx.db.query("fire_drills").withIndex("by_location_and_date", (q) => q.eq("locationId", locationId).gte("drillDate", from).lte("drillDate", to)).order("desc").take(n)),
      take("vehicle", () => ctx.db.query("vehicle_logs").withIndex("by_location_and_date", (q) => q.eq("locationId", locationId).gte("date", from).lte("date", to)).order("desc").take(n)),
      take("vendor", () => ctx.db.query("vendor_reviews").withIndex("by_location_and_date", (q) => q.eq("locationId", locationId).gte("visitDate", from).lte("visitDate", to)).order("desc").take(n)),
      take("expense", () => ctx.db.query("maint_expenses").withIndex("by_location_and_date", (q) => q.eq("locationId", locationId).gte("date", from).lte("date", to)).order("desc").take(n)),
    ]);

    // Names for the people and vehicles the rows point at
    const userIds = [...new Set([...orders.map((o) => o.assignedTo ?? o.createdBy), ...drills.map((d) => d.createdBy)])];
    const people = new Map<string, string>();
    for (const id of userIds) {
      if (!id) continue;
      const u = await ctx.db.get("users", id);
      if (u) people.set(id, u.name ?? u.email ?? "Staff");
    }
    const vehicleNames = new Map<string, string>();
    for (const id of new Set(vlogs.map((l) => l.vehicleId))) {
      const veh: Doc<"vehicles"> | null = await ctx.db.get("vehicles", id);
      if (veh) vehicleNames.set(id, veh.name);
    }

    const rows: MaintRecord[] = [
      ...orders.map((o): MaintRecord => ({
        id: o._id, kind: "work_order", when: o.completedAt ?? new Date(o._creationTime).toISOString(),
        title: `${ORDER_TYPE_LABELS[o.orderType] ?? "Work order"}${o.unitNumber ? `, Apt ${o.unitNumber}` : o.location ? `, ${o.location}` : ""}`,
        detail: [o.description, o.completionNote && `Done: ${o.completionNote}`, o.cost !== undefined && `Cost ${money(Math.round(o.cost * 100))}`].filter(Boolean).join(". "),
        by: people.get(o.assignedTo ?? o.createdBy) ?? "Staff", flagged: o.priority === "urgent",
      })),
      ...pm.map((l): MaintRecord => ({ id: l._id, kind: "pm", when: l.doneOn, title: l.taskName, detail: l.note ?? "", by: l.doneByName, flagged: false })),
      ...water.map((w): MaintRecord => ({
        id: w._id, kind: "water", when: w.readingAt, title: `${w.area}: ${w.tempF} °F`,
        detail: w.inRange ? "In range" : `Out of range. ${w.actionTaken ?? ""}`.trim(), by: w.recordedByName, flagged: !w.inRange,
      })),
      ...pest.map((p): MaintRecord => ({
        id: p._id, kind: "pest", when: p.serviceDate, title: `${p.providerName}: ${ACTIVITY_LABEL[p.activity]}`,
        detail: [p.areas.join(", "), p.pests.length > 0 && `Found: ${p.pests.join(", ")}`, p.treatment, p.followUp && `Follow-up: ${p.followUp}`].filter(Boolean).join(". "),
        by: p.loggedByName, flagged: p.activity === "high" || p.activity === "moderate",
      })),
      ...drills.map((d): MaintRecord => ({
        id: d._id, kind: "drill", when: d.drillDate,
        title: d.drillType === "fire" ? `Fire drill, ${d.shift} shift` : "Disaster drill",
        detail: [d.evacuationTimeMinutes !== undefined && `Evacuated in ${d.evacuationTimeMinutes} min`, d.participantCount !== undefined && `${d.participantCount} took part`, d.issues && `Issues: ${d.issues}`, d.correctiveActions && `Action: ${d.correctiveActions}`].filter(Boolean).join(". "),
        by: d.conductedBy, flagged: !!d.issues,
      })),
      ...vlogs.map((l): MaintRecord => ({
        id: l._id, kind: "vehicle", when: l.date,
        title: `${vehicleNames.get(l.vehicleId) ?? "Vehicle"}: ${LOG_LABEL[l.kind]}${l.kind === "inspection" ? (l.passed === false ? " (failed)" : " (passed)") : ""}`,
        detail: [l.mileage !== undefined && `${l.mileage.toLocaleString("en-US")} miles`, l.notes].filter(Boolean).join(". "),
        by: l.loggedByName, flagged: l.passed === false,
      })),
      ...reviews.map((r): MaintRecord => ({
        id: r._id, kind: "vendor", when: r.visitDate, title: `${r.vendorName}: ${RATING_LABEL[r.rating]}`, detail: r.notes ?? "", by: r.reviewedByName, flagged: r.rating === "poor",
      })),
      ...expenses.map((e): MaintRecord => ({
        id: e._id, kind: "expense", when: e.date, title: `${money(e.amountCents)}, ${isBudgetCategory(e.category) ? CATEGORY_LABEL[e.category] : e.category}`,
        detail: [e.description, e.vendorName && `Vendor: ${e.vendorName}`].filter(Boolean).join(". "), by: e.loggedByName, flagged: false,
      })),
    ];
    // Newest first; instants and days compare correctly by their date prefix
    rows.sort((a, b) => b.when.localeCompare(a.when));
    return { rows, truncated, error: null };
  },
});
