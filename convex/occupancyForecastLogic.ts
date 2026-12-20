/** Pure helpers for the 90-day occupancy forecast. All dates are YYYY-MM-DD calendar days. */
import { daysBetweenDates } from "./occupancyTrendsLogic";

export const FORECAST_DAYS = 90;
/** Approved prospects with no move-in date are assumed to arrive within this many days. */
export const UNDATED_ARRIVAL_DAYS = 30;

export type ForecastKind = "move_in" | "move_out";
export type ForecastSource = "planned_move_in" | "approved_no_date" | "move_out_notice" | "discharge_notice";
export type Certainty = "expected" | "possible";

export type ForecastEvent = {
  leadId: string;
  name: string;
  date: string; // date it counts toward the forecast
  originalDate?: string; // the recorded date, when it was moved (past due or undated)
  kind: ForecastKind;
  source: ForecastSource;
  certainty: Certainty;
  apartment?: string;
  overdue: boolean;
};

export type ForecastPoint = {
  date: string;
  label: string;
  expected: number;
  possible: number;
  expectedPct: number | null;
  possiblePct: number | null;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY = /^\d{4}-\d{2}-\d{2}/;
export const toDay = (s: string | undefined) => (s && DAY.test(s) ? s.slice(0, 10) : undefined);

export function addDays(day: string, n: number): string {
  const d = new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10) + n));
  return d.toISOString().slice(0, 10);
}

const label = (day: string) => `${MONTHS[+day.slice(5, 7) - 1]} ${+day.slice(8, 10)}`;
const pct = (n: number, apartments: number) => (apartments ? Math.min(100, Math.round((n / apartments) * 1000) / 10) : null);

type Departure = { leadId: string; name: string; date: string; source: "move_out_notice" | "discharge_notice"; apartment?: string };
type Arrival = { leadId: string; name: string; moveInDate?: string; apartment?: string };

/**
 * Turn notices and prospects into dated forecast events within the window.
 * - Each current resident leaves at most once (earliest of their move-out notice or discharge date).
 * - Past-due move-outs count today; past-due or undated move-ins are only "possible".
 */
export function buildEvents(input: {
  today: string;
  days?: number;
  residentIds: Set<string>;
  departures: Departure[];
  arrivals: Arrival[];
}): ForecastEvent[] {
  const { today } = input;
  const end = addDays(today, input.days ?? FORECAST_DAYS);
  const leaving = new Map<string, Departure>();
  for (const d of input.departures) {
    const date = toDay(d.date);
    if (!date || !input.residentIds.has(d.leadId)) continue;
    const prev = leaving.get(d.leadId);
    // Keep the earliest date, but remember the apartment from the move-out notice
    if (!prev || date < prev.date) leaving.set(d.leadId, { ...d, date, apartment: d.apartment ?? prev?.apartment });
    else if (!prev.apartment && d.apartment) prev.apartment = d.apartment;
  }

  const events: ForecastEvent[] = [];
  for (const d of leaving.values()) {
    if (d.date > end) continue;
    const overdue = d.date < today;
    events.push({
      leadId: d.leadId, name: d.name, kind: "move_out", source: d.source, certainty: "expected", apartment: d.apartment, overdue,
      date: overdue ? today : d.date, originalDate: overdue ? d.date : undefined,
    });
  }
  for (const a of input.arrivals) {
    if (input.residentIds.has(a.leadId)) continue;
    const date = toDay(a.moveInDate);
    if (date && date > end) continue;
    const overdue = !!date && date < today;
    const base = { leadId: a.leadId, name: a.name, kind: "move_in" as const, apartment: a.apartment, overdue };
    if (!date) {
      events.push({ ...base, source: "approved_no_date", certainty: "possible", date: addDays(today, UNDATED_ARRIVAL_DAYS) });
    } else if (overdue) {
      events.push({ ...base, source: "planned_move_in", certainty: "possible", date: today, originalDate: date });
    } else {
      events.push({ ...base, source: "planned_move_in", certainty: "expected", date });
    }
  }
  return events.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}

/** Weekly checkpoints from today through the end of the window. */
export function checkpoints(today: string, days = FORECAST_DAYS): string[] {
  const out: string[] = [];
  for (let i = 0; i < days; i += 7) out.push(addDays(today, i));
  out.push(addDays(today, days));
  return out;
}

/**
 * Residents expected at each weekly checkpoint.
 * "expected" uses dated move-ins and notices; "possible" also adds past-due and undated approved prospects.
 */
export function buildForecast(input: { today: string; apartments: number; residentsNow: number; events: ForecastEvent[]; days?: number }) {
  const days = input.days ?? FORECAST_DAYS;
  const delta = (e: ForecastEvent) => (e.kind === "move_in" ? 1 : -1);
  const countAt = (date: string, includePossible: boolean) =>
    input.residentsNow + input.events.filter((e) => e.date <= date && (includePossible || e.certainty === "expected")).reduce((s, e) => s + delta(e), 0);

  const points: ForecastPoint[] = checkpoints(input.today, days).map((date) => {
    const expected = Math.max(0, countAt(date, false));
    const possible = Math.max(0, countAt(date, true));
    return { date, label: label(date), expected, possible, expectedPct: pct(expected, input.apartments), possiblePct: pct(possible, input.apartments) };
  });

  const at = (offset: number) => {
    const date = addDays(input.today, offset);
    const expected = Math.max(0, countAt(date, false));
    return { date, expected, expectedPct: pct(expected, input.apartments), possiblePct: pct(Math.max(0, countAt(date, true)), input.apartments) };
  };
  // Lowest point uses every event date, not just weekly checkpoints, so a short dip isn't missed
  const dates = [input.today, ...input.events.filter((e) => e.certainty === "expected").map((e) => e.date)];
  const low = dates.reduce((best, d) => {
    const n = Math.max(0, countAt(d, false));
    return n < best.expected ? { date: d, expected: n } : best;
  }, { date: input.today, expected: Math.max(0, countAt(input.today, false)) });
  const peak = Math.max(...points.map((p) => p.possible));

  const count = (kind: ForecastKind, certainty: Certainty) => input.events.filter((e) => e.kind === kind && e.certainty === certainty).length;
  return {
    points,
    summary: {
      nowPct: pct(input.residentsNow, input.apartments),
      in30: at(30),
      in60: at(60),
      in90: at(days),
      lowest: { ...low, expectedPct: pct(low.expected, input.apartments), daysAway: daysBetweenDates(input.today, low.date) },
      expectedMoveIns: count("move_in", "expected"),
      possibleMoveIns: count("move_in", "possible"),
      expectedMoveOuts: count("move_out", "expected"),
      overdue: input.events.filter((e) => e.overdue).length,
      // More residents than apartments means double-booked arrivals or missing apartment records
      overCapacity: input.apartments > 0 && peak > input.apartments,
    },
  };
}
