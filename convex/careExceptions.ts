import { query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser } from "./locationScope.ts";
import { POOR_INTAKE_PERCENT, SHIFTS, classifyCare, shiftBoundaryUtc, type Shift } from "./careChartingLogic.ts";
import { MAX_RESIDENTS, scopedResidents, taskExpected, tasksFor } from "./careCharting.ts";
import { leavesDuring } from "./residentLeaves.ts";
import { awayForShift } from "./residentLeavesLogic.ts";
import { can } from "./permissionGuard.ts";

// Missed care follow-up belongs to "Manage" in Care Charting (Settings → Role Permissions)
const LOOKBACK_DAYS = 3;

// ─── Missed care (shared by the nurse view and Survey Reports) ───────────────

export type CareExceptionRow = {
  date: string;
  shift: Shift;
  leadId: Id<"leads">;
  residentName: string;
  unitNumber: string | null;
  taskLabel: string;
  outcome: "missed" | "refused" | "poor_intake";
  reason: string | null;
  mealPercent: number | null;
  staffName: string | null;
  chartedAt: string | null;
};

export type CareExceptionReport = {
  totals: { expected: number; charted: number; missed: number; refused: number; notNeeded: number; poorIntake: number; completionRate: number | null };
  rows: CareExceptionRow[];
  truncated: boolean;
};

const MAX_ROWS = 2000;
const MAX_CHARTS = 16000;

export async function buildCareExceptions(
  ctx: QueryCtx,
  residents: Doc<"leads">[],
  days: string[],
  tzOffsetMinutes: number,
  nowMs: number,
): Promise<CareExceptionReport> {
  const residentMap = new Map(residents.map((r) => [r._id, r]));
  const rangeStart = days.length ? new Date(shiftBoundaryUtc(days[0], "day", "start", tzOffsetMinutes)).toISOString() : "";
  const rangeEnd = days.length ? new Date(shiftBoundaryUtc(days[days.length - 1], "night", "end", tzOffsetMinutes)).toISOString() : "";
  const [tasks, charts, leaves] = await Promise.all([
    tasksFor(ctx, residents.map((r) => r._id)),
    days.length
      ? ctx.db.query("care_charts").withIndex("by_date_and_shift", (q) => q.gte("date", days[0]).lte("date", days[days.length - 1])).take(MAX_CHARTS)
      : Promise.resolve([]),
    days.length ? leavesDuring(ctx, residents, rangeStart, rangeEnd) : Promise.resolve(new Map<Id<"leads">, Doc<"resident_leaves">[]>()),
  ]);
  const chartMap = new Map(charts.map((c) => [`${c.taskId}|${c.date}|${c.shift}`, c]));

  const totals = { expected: 0, charted: 0, missed: 0, refused: 0, notNeeded: 0, poorIntake: 0 };
  const raw: Array<Omit<CareExceptionRow, "staffName"> & { staffId: Id<"users"> | null }> = [];

  for (const date of days) {
    for (const shift of SHIFTS) {
      const start = shiftBoundaryUtc(date, shift, "start", tzOffsetMinutes);
      const end = shiftBoundaryUtc(date, shift, "end", tzOffsetMinutes);
      if (start > nowMs) continue; // future shifts aren't due yet
      for (const task of tasks) {
        if (!task.shifts.includes(shift) || !taskExpected(task, start, end)) continue;
        const lead = residentMap.get(task.leadId);
        if (!lead) continue;
        const c = chartMap.get(`${task._id}|${date}|${shift}`);
        // Residents out of the building (hospital, leave) aren't expected to get care that shift
        if (!c && leaves.get(lead._id)?.some((l) => awayForShift(l, start, end))) continue;
        const outcome = classifyCare(c?.status ?? null, end, nowMs);
        if (outcome === "pending") continue;
        totals.expected++;
        if (outcome === "missed") totals.missed++;
        else {
          totals.charted++;
          if (outcome === "refused") totals.refused++;
          if (outcome === "not_needed") totals.notNeeded++;
        }
        const poor = outcome === "done" && c?.mealPercent !== undefined && c.mealPercent <= POOR_INTAKE_PERCENT;
        if (poor) totals.poorIntake++;
        const flagged = outcome === "missed" ? "missed" : outcome === "refused" ? "refused" : poor ? "poor_intake" : null;
        if (flagged && raw.length < MAX_ROWS) {
          raw.push({
            date, shift, leadId: lead._id, residentName: `${lead.firstName} ${lead.lastName}`, unitNumber: lead.unitNumber ?? null,
            taskLabel: task.label, outcome: flagged, reason: c?.reason ?? null, mealPercent: c?.mealPercent ?? null,
            staffId: c?.chartedBy ?? null, chartedAt: c?.chartedAt ?? null,
          });
        }
      }
    }
  }

  const staffIds = [...new Set(raw.flatMap((r) => (r.staffId ? [r.staffId] : [])))];
  const staff = await Promise.all(staffIds.map((id) => ctx.db.get(id)));
  const names = new Map(staff.flatMap((s) => (s ? [[s._id, s.name ?? s.email ?? "Staff"] as const] : [])));
  const shiftOrder = { day: 0, evening: 1, night: 2 } as const;

  return {
    totals: { ...totals, completionRate: totals.expected ? Math.round((totals.charted / totals.expected) * 100) : null },
    rows: raw
      .sort((a, b) => b.date.localeCompare(a.date) || shiftOrder[b.shift] - shiftOrder[a.shift] || a.residentName.localeCompare(b.residentName))
      .map(({ staffId, ...r }) => ({ ...r, staffName: staffId ? names.get(staffId) ?? "Staff" : null })),
    truncated: residents.length >= MAX_RESIDENTS || charts.length >= MAX_CHARTS || raw.length >= MAX_ROWS,
  };
}

function recentDays(today: string, count: number): string[] {
  const d = new Date(`${today}T00:00:00Z`);
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const day = new Date(d);
    day.setUTCDate(d.getUTCDate() - i);
    out.push(day.toISOString().slice(0, 10));
  }
  return out;
}

/** Missed, refused and poor-intake care over the last few days, for the nurse's follow-up list. */
export const recentExceptions = query({
  args: { today: v.string(), tzOffsetMinutes: v.number() },
  handler: async (ctx, args): Promise<CareExceptionReport | null> => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    if (!(await can(ctx, user, "care_charting", "manage"))) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.today)) throw new ConvexError({ message: "Date must be YYYY-MM-DD", code: "BAD_REQUEST" });
    const residents = await scopedResidents(ctx, user);
    return buildCareExceptions(ctx, residents, recentDays(args.today, LOOKBACK_DAYS), args.tzOffsetMinutes, Date.now());
  },
});
