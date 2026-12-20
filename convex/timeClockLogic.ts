// Pure time-clock math shared by the backend and the UI.

export const LATE_GRACE_MINUTES = 5;
/** An open punch older than this almost always means someone forgot to clock out. */
export const MISSED_PUNCH_HOURS = 16;
export const WEEKLY_OVERTIME_MINUTES = 40 * 60;
/** Warn staff and managers once a week passes this. */
export const NEAR_OVERTIME_MINUTES = 36 * 60;
/** How far from a scheduled start a punch still counts as that shift. */
export const SHIFT_MATCH_WINDOW_MINUTES = 4 * 60;
export const MAX_BREAKS = 6;
/** Bi-weekly pay periods run Monday–Sunday, counted from this Monday. */
export const PERIOD_ANCHOR = "2026-01-05";
export const PERIOD_DAYS = 14;

const DAY_MS = 86_400_000;
const MIN_MS = 60_000;

export type BreakSpan = { startAt: string; endAt?: string };
export type PunchTimes = {
  clockInAt: string;
  clockOutAt?: string;
  breaks: BreakSpan[];
  manualBreakMinutes?: number;
};

const dayIndex = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / DAY_MS);

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Pay period (inclusive start/end calendar days) containing `date`. */
export function payPeriodFor(date: string): { start: string; end: string } {
  const offset = dayIndex(date) - dayIndex(PERIOD_ANCHOR);
  const periods = Math.floor(offset / PERIOD_DAYS);
  const start = addDays(PERIOD_ANCHOR, periods * PERIOD_DAYS);
  return { start, end: addDays(start, PERIOD_DAYS - 1) };
}

/** Monday of the week containing `date`. */
export function weekStartFor(date: string): string {
  const weekday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7; // Mon = 0
  return addDays(date, -weekday);
}

/** Local calendar day for an instant. `tzOffsetMinutes` is the browser's getTimezoneOffset(). */
export function localDate(ms: number, tzOffsetMinutes: number): string {
  return new Date(ms - tzOffsetMinutes * MIN_MS).toISOString().slice(0, 10);
}

/** UTC ms for a local "HH:MM" on a calendar day. */
export function localTimeMs(date: string, hhmm: string, tzOffsetMinutes: number): number {
  return Date.parse(`${date}T${hhmm}:00Z`) + tzOffsetMinutes * MIN_MS;
}

/** A scheduled shift's window; an end at or before the start runs past midnight. */
export function shiftWindow(date: string, start: string, end: string, tzOffsetMinutes: number) {
  const startMs = localTimeMs(date, start, tzOffsetMinutes);
  let endMs = localTimeMs(date, end, tzOffsetMinutes);
  if (endMs <= startMs) endMs += DAY_MS;
  return { startMs, endMs };
}

const spanMinutes = (fromMs: number, toMs: number) => Math.max(0, Math.round((toMs - fromMs) / MIN_MS));

export function breakMinutes(p: PunchTimes, nowMs: number): number {
  if (p.manualBreakMinutes !== undefined) return p.manualBreakMinutes;
  const endCap = p.clockOutAt ? Date.parse(p.clockOutAt) : nowMs;
  return p.breaks.reduce(
    (sum, b) => sum + spanMinutes(Date.parse(b.startAt), Math.min(b.endAt ? Date.parse(b.endAt) : nowMs, endCap)),
    0,
  );
}

/** Paid minutes: time on the clock minus unpaid breaks (open punches count up to now). */
export function workedMinutes(p: PunchTimes, nowMs: number): number {
  const end = p.clockOutAt ? Date.parse(p.clockOutAt) : nowMs;
  return Math.max(0, spanMinutes(Date.parse(p.clockInAt), end) - breakMinutes(p, nowMs));
}

export function isOnBreak(p: PunchTimes): boolean {
  return !p.clockOutAt && p.breaks.some((b) => !b.endAt);
}

/** Minutes late past the grace period, or 0. */
export function lateMinutes(clockInMs: number, scheduledStartMs: number): number {
  const late = Math.floor((clockInMs - scheduledStartMs) / MIN_MS);
  return late > LATE_GRACE_MINUTES ? late : 0;
}

/** Still clocked in long after any normal shift. */
export function isMissedClockOut(p: PunchTimes, nowMs: number): boolean {
  return !p.clockOutAt && nowMs - Date.parse(p.clockInAt) > MISSED_PUNCH_HOURS * 3_600_000;
}

/** A closed punch so long it was probably a forgotten clock-out. */
export function isOverlong(p: PunchTimes): boolean {
  return !!p.clockOutAt && Date.parse(p.clockOutAt) - Date.parse(p.clockInAt) > MISSED_PUNCH_HOURS * 3_600_000;
}

/** NOC (night) differential window in local time; it runs past midnight. */
export const NOC_START = "18:00";
export const NOC_END = "06:00";

const overlapMs = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/** Paid minutes that fall inside the NOC window, after unpaid breaks. */
export function nocMinutes(p: PunchTimes, nowMs: number, tzOffsetMinutes: number): number {
  const inMs = Date.parse(p.clockInAt);
  const outMs = p.clockOutAt ? Date.parse(p.clockOutAt) : nowMs;
  if (outMs <= inMs) return 0;
  // Every night window that could touch this punch, starting the evening before clock-in
  const windows: { s: number; e: number }[] = [];
  for (let d = addDays(localDate(inMs, tzOffsetMinutes), -1); d <= localDate(outMs, tzOffsetMinutes); d = addDays(d, 1)) {
    const w = shiftWindow(d, NOC_START, NOC_END, tzOffsetMinutes);
    windows.push({ s: w.startMs, e: w.endMs });
  }
  const inWindow = (a: number, b: number) => windows.reduce((sum, w) => sum + overlapMs(a, b, w.s, w.e), 0);
  const nightMs = inWindow(inMs, outMs);
  if (nightMs === 0) return 0;
  if (p.manualBreakMinutes !== undefined) {
    // No break times on record, so spread the manual break evenly across the shift
    const spanMs = outMs - inMs;
    return Math.max(0, Math.round((nightMs / MIN_MS) * Math.max(0, 1 - (p.manualBreakMinutes * MIN_MS) / spanMs)));
  }
  const breakNightMs = p.breaks.reduce((sum, b) => {
    const bs = Math.max(Date.parse(b.startAt), inMs);
    const be = Math.min(b.endAt ? Date.parse(b.endAt) : nowMs, outMs);
    return be > bs ? sum + inWindow(bs, be) : sum;
  }, 0);
  return Math.max(0, Math.round((nightMs - breakNightMs) / MIN_MS));
}

export type WeekTotal = { weekStart: string; minutes: number; regular: number; overtime: number };

/** Splits a pay period's daily minutes into weeks, with overtime past 40 hours each week. */
export function periodTotals(days: { date: string; minutes: number }[], periodStart: string) {
  const weeks: WeekTotal[] = Array.from({ length: PERIOD_DAYS / 7 }, (_, i) => ({
    weekStart: addDays(periodStart, i * 7), minutes: 0, regular: 0, overtime: 0,
  }));
  for (const d of days) {
    const idx = Math.floor((dayIndex(d.date) - dayIndex(periodStart)) / 7);
    if (idx >= 0 && idx < weeks.length) weeks[idx].minutes += d.minutes;
  }
  for (const w of weeks) {
    w.overtime = Math.max(0, w.minutes - WEEKLY_OVERTIME_MINUTES);
    w.regular = w.minutes - w.overtime;
  }
  const sum = (k: "minutes" | "regular" | "overtime") => weeks.reduce((s, w) => s + w[k], 0);
  return { weeks, total: sum("minutes"), regular: sum("regular"), overtime: sum("overtime") };
}

export function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m}m` : m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** Payroll-style decimal hours, e.g. 450 → "7.50". */
export const decimalHours = (minutes: number) => (minutes / 60).toFixed(2);
