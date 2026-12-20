/** Pure helpers for the occupancy trends charts. All dates are YYYY-MM-DD calendar days. */

export type Stay = { moveIn?: string; moveOut?: string };
export type WaitSpan = { addedOn: string; closedOn?: string; placed: boolean };
export type Turnover = { startedOn: string; endedOn: string };

export type MonthPoint = {
  month: string; // YYYY-MM
  label: string; // "Oct '26"
  residents: number;
  occupancyPct: number | null;
  vacancies: number | null;
  moveIns: number;
  moveOuts: number;
  waitlist: number;
  placements: number;
  avgPlacementDays: number | null;
  turnovers: number;
  avgTurnoverDays: number | null;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (s: string | undefined) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : undefined);

export function daysBetweenDates(from: string, to: string): number {
  const a = Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10));
  const b = Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

/** The last `count` calendar months ending with today's month, oldest first. */
export function monthRange(today: string, count: number): { month: string; start: string; end: string; label: string }[] {
  const y = +today.slice(0, 4);
  const m = +today.slice(5, 7) - 1;
  const out = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - i, 1));
    const yy = d.getUTCFullYear();
    const mm = d.getUTCMonth();
    const last = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
    const month = `${yy}-${String(mm + 1).padStart(2, "0")}`;
    // The current month is measured as of today, not its last day
    const end = i === 0 ? today : `${month}-${String(last).padStart(2, "0")}`;
    out.push({ month, start: `${month}-01`, end, label: `${MONTHS[mm]} '${String(yy).slice(2)}` });
  }
  return out;
}

const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10 : null);
const within = (d: string | undefined, start: string, end: string) => !!d && d >= start && d <= end;

/**
 * Month-by-month trends rebuilt from move-in/out dates, waitlist dates and finished turnovers.
 * Occupancy uses today's apartment count, since past apartment counts aren't recorded.
 */
export function buildTrends(input: {
  today: string;
  months: number;
  apartments: number;
  stays: Stay[];
  waits: WaitSpan[];
  turnovers: Turnover[];
}): MonthPoint[] {
  const stays = input.stays.map((s) => ({ moveIn: day(s.moveIn), moveOut: day(s.moveOut) }));
  return monthRange(input.today, input.months).map(({ month, start, end, label }) => {
    const residents = stays.filter((s) => s.moveIn && s.moveIn <= end && (!s.moveOut || s.moveOut > end)).length;
    const placed = input.waits.filter((w) => w.placed && within(w.closedOn, start, end));
    const turns = input.turnovers.filter((t) => within(t.endedOn, start, end));
    return {
      month,
      label,
      residents,
      occupancyPct: input.apartments ? Math.min(100, Math.round((residents / input.apartments) * 1000) / 10) : null,
      vacancies: input.apartments ? Math.max(0, input.apartments - residents) : null,
      moveIns: stays.filter((s) => within(s.moveIn, start, end)).length,
      moveOuts: stays.filter((s) => within(s.moveOut, start, end)).length,
      waitlist: input.waits.filter((w) => w.addedOn <= end && (!w.closedOn || w.closedOn > end)).length,
      placements: placed.length,
      avgPlacementDays: avg(placed.map((w) => daysBetweenDates(w.addedOn, w.closedOn!))),
      turnovers: turns.length,
      avgTurnoverDays: avg(turns.map((t) => daysBetweenDates(t.startedOn, t.endedOn))),
    };
  });
}

/** Headline numbers for the whole range, weighting every placement and turnover equally. */
export function summarize(points: MonthPoint[], waits: WaitSpan[], turnovers: Turnover[], range: { start: string; end: string }) {
  const placed = waits.filter((w) => w.placed && within(w.closedOn, range.start, range.end));
  const turns = turnovers.filter((t) => within(t.endedOn, range.start, range.end));
  const first = points[0];
  const last = points[points.length - 1];
  return {
    occupancyPct: last?.occupancyPct ?? null,
    occupancyChange: first?.occupancyPct != null && last?.occupancyPct != null ? Math.round((last.occupancyPct - first.occupancyPct) * 10) / 10 : null,
    moveIns: points.reduce((s, p) => s + p.moveIns, 0),
    moveOuts: points.reduce((s, p) => s + p.moveOuts, 0),
    waitlistNow: last?.waitlist ?? 0,
    placements: placed.length,
    avgPlacementDays: avg(placed.map((w) => daysBetweenDates(w.addedOn, w.closedOn!))),
    turnovers: turns.length,
    avgTurnoverDays: avg(turns.map((t) => daysBetweenDates(t.startedOn, t.endedOn))),
  };
}
