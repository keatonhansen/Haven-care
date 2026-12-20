/** Pure helpers for the monthly census report. All dates are YYYY-MM-DD calendar days. */
import { buildTrends, daysBetweenDates, type Stay, type Turnover, type WaitSpan } from "./occupancyTrendsLogic";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** First/last day of a YYYY-MM month, capped at today for the current month. Null for bad or future months. */
export function monthBounds(month: string, today: string) {
  if (!/^\d{4}-\d{2}$/.test(month) || !/^\d{4}-\d{2}-\d{2}$/.test(today)) return null;
  const y = +month.slice(0, 4);
  const m = +month.slice(5, 7);
  if (m < 1 || m > 12) return null;
  const start = `${month}-01`;
  if (start > today) return null;
  const last = `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
  const end = last < today ? last : today;
  return { start, end, isPartial: end !== last, label: `${MONTHS[m - 1]} ${y}` };
}

/** The last `count` months ending with today's month, newest first. */
export function recentMonths(today: string, count: number): string[] {
  const y = +today.slice(0, 4);
  const m = +today.slice(5, 7) - 1;
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(y, m - i, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  });
}

const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10 : null);
const within = (d: string | undefined, start: string, end: string) => !!d && d >= start && d <= end;

/** Month summary using the same occupancy rules as the Trends charts. */
export function monthSummary(input: { start: string; end: string; apartments: number; stays: Stay[]; waits: WaitSpan[]; turnovers: Turnover[] }) {
  // Two-month trend window ending on the report's last day gives the opening (prior month end) and closing counts
  const [prior, current] = buildTrends({ today: input.end, months: 2, apartments: input.apartments, stays: input.stays, waits: input.waits, turnovers: input.turnovers });
  const placed = input.waits.filter((w) => w.placed && within(w.closedOn, input.start, input.end));
  const turns = input.turnovers.filter((t) => within(t.endedOn, input.start, input.end));
  return {
    openingResidents: prior.residents,
    openingPct: prior.occupancyPct,
    closingResidents: current.residents,
    closingPct: current.occupancyPct,
    vacancies: current.vacancies,
    moveIns: current.moveIns,
    moveOuts: current.moveOuts,
    netChange: current.moveIns - current.moveOuts,
    waitlistEnd: current.waitlist,
    waitlistAdded: input.waits.filter((w) => within(w.addedOn, input.start, input.end)).length,
    placements: placed.length,
    avgPlacementDays: avg(placed.map((w) => daysBetweenDates(w.addedOn, w.closedOn!))),
    turnovers: turns.length,
    avgTurnoverDays: avg(turns.map((t) => daysBetweenDates(t.startedOn, t.endedOn))),
    longestTurnoverDays: turns.reduce((m, t) => Math.max(m, daysBetweenDates(t.startedOn, t.endedOn)), 0) || null,
  };
}

export type MonthSummary = ReturnType<typeof monthSummary>;
