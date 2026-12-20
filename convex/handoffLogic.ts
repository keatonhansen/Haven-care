// Pure rules for the shift handoff report, shared by the backend query and tests.
import { SHIFTS, shiftAt, shiftBoundaryUtc, SHIFT_HOURS, type Shift } from "./careChartingLogic.ts";
import { WINDOW_DUE_HOUR } from "./surveyLogic.ts";

/** Incoming staff usually open the report this long into their shift, so show the one that just ended. */
export const HANDOFF_LOOKBACK_HOURS = 3;
/** Appointments shown as "coming up" after the shift ends */
export const UPCOMING_HOURS = 24;

/** Longest per-resident handoff note; these are quick "watch for…" lines, not charting. */
export const MAX_RESIDENT_NOTE = 280;
/** A resident can't collect more notes than this on one handoff. */
export const MAX_NOTES_PER_RESIDENT = 10;

/** Error text for a per-resident handoff note, or null when it can be saved. */
export function residentNoteProblem(text: string): string | null {
  const t = text.trim();
  if (!t) return "Write a short note first";
  if (t.length > MAX_RESIDENT_NOTE) return `Keep handoff notes under ${MAX_RESIDENT_NOTE} characters`;
  return null;
}

/** Whole days a review is past its due date (0 when it isn't overdue). */
export function daysOverdue(dueDate: string, today: string): number {
  const ms = Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueDate}T00:00:00Z`);
  return Number.isFinite(ms) && ms > 0 ? Math.round(ms / 86_400_000) : 0;
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function previousShift(date: string, shift: Shift): { date: string; shift: Shift } {
  const i = SHIFTS.indexOf(shift);
  return i === 0 ? { date: addDays(date, -1), shift: "night" } : { date, shift: SHIFTS[i - 1] };
}

/** Early in a shift the useful report is the one just handed over; later it's the shift in progress. */
export function defaultHandoffShift(local: Date): { date: string; shift: Shift } {
  const current = shiftAt(local);
  const startHour = SHIFT_HOURS[current.shift][0] % 24;
  const hoursIn = (local.getHours() - startHour + 24) % 24;
  return hoursIn < HANDOFF_LOOKBACK_HOURS ? previousShift(current.date, current.shift) : current;
}

export function shiftWindow(date: string, shift: Shift, tzOffsetMinutes: number) {
  return {
    startMs: shiftBoundaryUtc(date, shift, "start", tzOffsetMinutes),
    endMs: shiftBoundaryUtc(date, shift, "end", tzOffsetMinutes),
  };
}

/** UTC ms for a local "YYYY-MM-DD" + "HH:MM", or null when the time is missing or malformed. */
export function localToUtcMs(date: string, time: string | undefined, tzOffsetMinutes: number): number | null {
  const m = time?.match(/^(\d{1,2}):(\d{2})/);
  const [y, mo, d] = date.slice(0, 10).split("-").map(Number);
  if (!m || !y || !mo || !d) return null;
  return Date.UTC(y, mo - 1, d, Number(m[1]), Number(m[2])) + tzOffsetMinutes * 60_000;
}

/** Which shift a scheduled med pass belongs to (PRN and unknown windows return null). */
export function shiftForWindow(timeWindow: string): Shift | null {
  const hour = WINDOW_DUE_HOUR[timeWindow];
  if (hour === undefined) return null;
  return (SHIFTS.find((s) => {
    const [start, end] = SHIFT_HOURS[s];
    return (hour >= start && hour < end) || (hour + 24 >= start && hour + 24 < end);
  }) ?? null);
}

type VitalKey = "weight" | "systolic" | "diastolic" | "pulse" | "oxygenSat" | "glucose" | "temperature";
type VitalReading = Partial<Record<VitalKey, number>>;
type Ranges = Record<VitalKey, { min: number; max: number }>;

const VITAL_LABELS: Record<VitalKey, (v: number) => string> = {
  weight: (v) => `Weight ${v} lb`,
  systolic: (v) => `Systolic ${v}`,
  diastolic: (v) => `Diastolic ${v}`,
  pulse: (v) => `Pulse ${v}`,
  oxygenSat: (v) => `O2 ${v}%`,
  glucose: (v) => `Glucose ${v}`,
  temperature: (v) => `Temp ${v}°F`,
};

/** Human-readable list of the readings outside normal range, e.g. ["O2 91%", "Pulse 112"]. */
export function vitalFlags(reading: VitalReading, ranges: Ranges): string[] {
  const out: string[] = [];
  for (const key of Object.keys(VITAL_LABELS) as VitalKey[]) {
    const value = reading[key];
    if (value === undefined) continue;
    if (value < ranges[key].min || value > ranges[key].max) out.push(VITAL_LABELS[key](value));
  }
  return out;
}
