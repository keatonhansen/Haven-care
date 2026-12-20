// Shared medication-safety rules for the Med Safety dashboard and Med Pass

/** Scheduled hour (local time) for each Med Pass window */
export const WINDOW_DUE_HOUR: Record<string, number> = { morning: 8, noon: 12, evening: 17, bedtime: 21 };

/** Doses given more than this long after the scheduled time count as late */
export const LATE_GRACE_MINUTES = 60;

/** Effectiveness follow-ups are due this long after a PRN dose */
export const PRN_FOLLOW_UP_MINUTES = 60;

export type DoseState = "on_time" | "late" | "missed" | "refused" | "held" | "na" | "upcoming" | "due";

export const DOSE_STATE_META: Record<DoseState, { label: string; className: string }> = {
  on_time: { label: "On time", className: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300" },
  late: { label: "Late", className: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  missed: { label: "Missed", className: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" },
  refused: { label: "Refused", className: "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300" },
  held: { label: "Held", className: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300" },
  na: { label: "N/A", className: "bg-muted text-muted-foreground" },
  upcoming: { label: "Upcoming", className: "bg-muted text-muted-foreground" },
  due: { label: "Due now", className: "bg-primary/10 text-primary" },
};

/** Local Date for when a dose was scheduled, from a YYYY-MM-DD calendar day and a window */
export function scheduledTime(date: string, timeWindow: string): Date | null {
  const hour = WINDOW_DUE_HOUR[timeWindow];
  if (hour === undefined) return null;
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d, hour, 0, 0, 0);
}

type DoseInput = { date: string; timeWindow: string; status: string | null; administeredAt: string | null };

export function classifyDose(dose: DoseInput, now: Date): DoseState {
  const due = scheduledTime(dose.date, dose.timeWindow);
  if (dose.status === "refused" || dose.status === "held" || dose.status === "na") return dose.status;
  if (!due) return dose.status === "given" ? "on_time" : "upcoming";
  const deadline = due.getTime() + LATE_GRACE_MINUTES * 60_000;

  if (dose.status === "given") {
    if (!dose.administeredAt) return "on_time";
    return new Date(dose.administeredAt).getTime() > deadline ? "late" : "on_time";
  }
  if (now.getTime() > deadline) return "missed";
  return now.getTime() >= due.getTime() ? "due" : "upcoming";
}

export type ComplianceTotals = Record<DoseState, number> & { total: number; rate: number | null };

/** Counts per state, plus on-time rate over doses whose outcome is known */
export function summarizeDoses(states: DoseState[]): ComplianceTotals {
  const totals: ComplianceTotals = {
    on_time: 0, late: 0, missed: 0, refused: 0, held: 0, na: 0, upcoming: 0, due: 0, total: states.length, rate: null,
  };
  for (const s of states) totals[s]++;
  const settled = totals.on_time + totals.late + totals.missed;
  totals.rate = settled > 0 ? Math.round((totals.on_time / settled) * 100) : null;
  return totals;
}

/** Color band for an on-time rate: green at 95%+, amber at 85%+, red below */
export function rateTone(rate: number | null): "good" | "warn" | "bad" | "none" {
  if (rate === null) return "none";
  if (rate >= 95) return "good";
  if (rate >= 85) return "warn";
  return "bad";
}

/** Whether a PRN dose given at `administeredAt` is ready for its effectiveness check */
export function isFollowUpDue(administeredAt: string | null, now: Date): boolean {
  if (!administeredAt) return true;
  return now.getTime() - new Date(administeredAt).getTime() >= PRN_FOLLOW_UP_MINUTES * 60_000;
}

export type Shift = "day" | "evening" | "night";
export const SHIFT_LABELS: Record<Shift, string> = { day: "Day (7a-3p)", evening: "Evening (3p-11p)", night: "Night (11p-7a)" };

/** Current shift from the local hour */
export function currentShift(now: Date): Shift {
  const h = now.getHours();
  if (h >= 7 && h < 15) return "day";
  if (h >= 15 && h < 23) return "evening";
  return "night";
}

/** YYYY-MM-DD for a local date */
export function localDay(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
