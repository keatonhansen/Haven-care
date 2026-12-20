// Pure Med Pass timing rules shared by the dashboard, the Med Pass page, and tests.

export const PASS_WINDOWS = ["morning", "noon", "evening", "bedtime"] as const;
export type PassWindow = (typeof PASS_WINDOWS)[number];

/** Scheduled local hour for each window. Mirrors WINDOW_DUE_HOUR in src/lib/med-safety.ts */
export const PASS_DUE_HOUR: Record<PassWindow, number> = { morning: 8, noon: 12, evening: 17, bedtime: 21 };

/** A dose is due from this many minutes before its scheduled time until this many after. Later is overdue. */
export const PASS_WINDOW_MINUTES = 60;

const END_OF_DAY = 24 * 60;

export type WindowPhase = "upcoming" | "due" | "overdue";

export const isPassWindow = (w: string): w is PassWindow => (PASS_WINDOWS as readonly string[]).includes(w);

/** Where a window stands at `nowMinutes` (minutes since local midnight). */
export function windowPhase(window: PassWindow, nowMinutes: number): WindowPhase {
  const due = PASS_DUE_HOUR[window] * 60;
  if (nowMinutes > due + PASS_WINDOW_MINUTES) return "overdue";
  if (nowMinutes >= due - PASS_WINDOW_MINUTES) return "due";
  return "upcoming";
}

/** Minutes into `day` at `now`. Past days count as fully elapsed, future days as not started. */
export function minutesIntoDay(day: string, today: string, now: Date): number {
  if (day < today) return END_OF_DAY + PASS_WINDOW_MINUTES + 1;
  if (day > today) return -END_OF_DAY;
  return now.getHours() * 60 + now.getMinutes();
}

/** Same as minutesIntoDay, for the backend: local time comes from the browser's getTimezoneOffset(). */
export function minutesIntoDayAt(day: string, nowMs: number, tzOffsetMinutes: number): number {
  const local = new Date(nowMs - tzOffsetMinutes * 60_000);
  const today = local.toISOString().slice(0, 10);
  if (day !== today) return minutesIntoDay(day, today, local);
  return local.getUTCHours() * 60 + local.getUTCMinutes();
}

export const isInEffect = (med: { startDate?: string; endDate?: string }, day: string) =>
  (!med.startDate || med.startDate <= day) && (!med.endDate || med.endDate >= day);

export type WindowTally = { scheduled: number; done: number; given: number };
export type PassTallies = Record<PassWindow, WindowTally>;

export const emptyTallies = (): PassTallies => ({
  morning: { scheduled: 0, done: 0, given: 0 },
  noon: { scheduled: 0, done: 0, given: 0 },
  evening: { scheduled: 0, done: 0, given: 0 },
  bedtime: { scheduled: 0, done: 0, given: 0 },
});

type MedLike = { _id: string; type: string; timeWindows: string[]; startDate?: string; endDate?: string; leadId?: string };
type AdminLike = { medicationId: string; timeWindow: string; status: string };

/**
 * Scheduled doses per window for one day. "done" counts any charted outcome (given, refused, held, N/A),
 * since those are documented and no longer waiting. Doses while the resident is out are skipped unless charted.
 */
export function tallyDoses<M extends MedLike>(
  meds: M[],
  admins: AdminLike[],
  day: string,
  isAway: (med: M, window: PassWindow) => boolean = () => false,
): PassTallies {
  const statusByDose = new Map(admins.map((a) => [`${a.medicationId}|${a.timeWindow}`, a.status]));
  const tallies = emptyTallies();
  for (const med of meds) {
    if (med.type === "prn" || !isInEffect(med, day)) continue;
    for (const tw of med.timeWindows) {
      if (!isPassWindow(tw)) continue;
      const status = statusByDose.get(`${med._id}|${tw}`);
      const charted = !!status && status !== "pending";
      if (!charted && isAway(med, tw)) continue;
      const t = tallies[tw];
      t.scheduled++;
      if (charted) t.done++;
      if (status === "given") t.given++;
    }
  }
  return tallies;
}

export type PassSummary = { scheduled: number; given: number; dueNow: number; overdue: number; waiting: number };

/** Due-now and overdue counts only include doses not yet charted. */
export function summarizePass(tallies: PassTallies, nowMinutes: number): PassSummary {
  const s: PassSummary = { scheduled: 0, given: 0, dueNow: 0, overdue: 0, waiting: 0 };
  for (const w of PASS_WINDOWS) {
    const t = tallies[w];
    const open = t.scheduled - t.done;
    s.scheduled += t.scheduled;
    s.given += t.given;
    s.waiting += open;
    const phase = windowPhase(w, nowMinutes);
    if (phase === "due") s.dueNow += open;
    else if (phase === "overdue") s.overdue += open;
  }
  return s;
}
