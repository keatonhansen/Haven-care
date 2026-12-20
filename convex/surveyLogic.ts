// Pure rules for survey-ready medication reports (shared by backend and tests)

/** Scheduled hour (facility local time) for each Med Pass window. Mirrors src/lib/med-safety.ts */
export const WINDOW_DUE_HOUR: Record<string, number> = { morning: 8, noon: 12, evening: 17, bedtime: 21 };
export const LATE_GRACE_MINUTES = 60;
export const MAX_REPORT_DAYS = 92;

export type DoseOutcome = "on_time" | "late" | "missed" | "refused" | "held" | "na" | "pending";

/**
 * UTC ms when a dose was due. `tzOffsetMinutes` is the browser's Date.getTimezoneOffset()
 * (positive west of UTC), so UTC = local + offset. DST shifts inside a range are ignored.
 */
export function dueAtUtc(date: string, timeWindow: string, tzOffsetMinutes: number): number | null {
  const hour = WINDOW_DUE_HOUR[timeWindow];
  const [y, m, d] = date.split("-").map(Number);
  if (hour === undefined || !y || !m || !d) return null;
  return Date.UTC(y, m - 1, d, hour) + tzOffsetMinutes * 60_000;
}

export function classifyDoseOutcome(
  dose: { date: string; timeWindow: string; status: string | null; administeredAt: string | null },
  tzOffsetMinutes: number,
  nowMs: number,
): DoseOutcome {
  if (dose.status === "refused" || dose.status === "held" || dose.status === "na") return dose.status;
  const due = dueAtUtc(dose.date, dose.timeWindow, tzOffsetMinutes);
  if (due === null) return dose.status === "given" ? "on_time" : "pending";
  const deadline = due + LATE_GRACE_MINUTES * 60_000;
  if (dose.status === "given") {
    if (!dose.administeredAt) return "on_time";
    return new Date(dose.administeredAt).getTime() > deadline ? "late" : "on_time";
  }
  return nowMs > deadline ? "missed" : "pending";
}

/** Exceptions a surveyor asks about */
export const EXCEPTION_OUTCOMES = new Set<DoseOutcome>(["late", "missed", "refused", "held"]);

/** Calendar days from start to end inclusive, or null if the range is invalid / too long */
export function reportDays(start: string, end: string): string[] | null {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(start) || !re.test(end) || start > end) return null;
  const out: string[] = [];
  const d = new Date(`${start}T00:00:00Z`);
  const last = new Date(`${end}T00:00:00Z`);
  while (d <= last) {
    out.push(d.toISOString().slice(0, 10));
    if (out.length > MAX_REPORT_DAYS) return null;
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

/** Keys whose values differ between two records, for audit before/after snapshots */
export function diffFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): { before: Record<string, unknown>; after: Record<string, unknown> } | null {
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const key of Object.keys(after)) {
    if (key.startsWith("_") || after[key] === undefined) continue;
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      b[key] = before[key] ?? null;
      a[key] = after[key];
    }
  }
  return Object.keys(a).length > 0 ? { before: b, after: a } : null;
}
