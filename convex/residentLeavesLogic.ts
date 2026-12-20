// Pure rules for hospital stays and leaves of absence, shared by the backend and the UI.

export const LEAVE_KINDS = ["hospital", "er", "rehab", "leave"] as const;
export type LeaveKind = (typeof LEAVE_KINDS)[number];

export const LEAVE_LABELS: Record<LeaveKind, string> = {
  hospital: "Hospital admission",
  er: "ER visit",
  rehab: "Rehab / skilled nursing",
  leave: "Leave of absence",
};

/** Short wording for badges ("Out · Hospital"). */
export const LEAVE_SHORT: Record<LeaveKind, string> = {
  hospital: "Hospital",
  er: "ER",
  rehab: "Rehab",
  leave: "On leave",
};

/** Transfers that count toward the hospitalization rate. */
export const HOSPITAL_KINDS: readonly LeaveKind[] = ["hospital", "er"];
export const isHospitalTransfer = (kind: LeaveKind) => HOSPITAL_KINDS.includes(kind);

export const RETURN_CHECKS = ["reassessed", "medsReconciled", "familyNotifiedOnReturn"] as const;
export type ReturnCheck = (typeof RETURN_CHECKS)[number];

export const RETURN_CHECK_LABELS: Record<ReturnCheck, string> = {
  reassessed: "Re-assessment done",
  medsReconciled: "Medications reconciled",
  familyNotifiedOnReturn: "Family told they're back",
};

/** A hospital transfer within this many days of coming back from the hospital is a readmission. */
export const READMIT_DAYS = 30;
const DAY_MS = 86_400_000;
/** Allow a little clock drift between devices when checking "not in the future". */
const FUTURE_SLACK_MS = 5 * 60_000;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isDay(value: string): boolean {
  return DAY_RE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

export function isIso(value: string): boolean {
  return value.includes("T") && !Number.isNaN(Date.parse(value));
}

type Span = { outAt: string; endedAt?: string };

/** Whether a leave covers any part of [startIso, endIso). */
export function overlaps(leave: Span, startIso: string, endIso: string): boolean {
  return leave.outAt < endIso && (!leave.endedAt || leave.endedAt > startIso);
}

/** Whether a leave covers the whole of [startIso, endIso). */
export function coversWhole(leave: Span, startIso: string, endIso: string): boolean {
  return leave.outAt <= startIso && (!leave.endedAt || leave.endedAt >= endIso);
}

/** UTC instants for a local calendar day. `tzOffsetMinutes` is getTimezoneOffset() (positive west of UTC). */
export function localDayBounds(day: string, tzOffsetMinutes: number): { start: string; end: string } {
  const [y, m, d] = day.split("-").map(Number);
  const start = Date.UTC(y, m - 1, d) + tzOffsetMinutes * 60_000;
  return { start: new Date(start).toISOString(), end: new Date(start + DAY_MS).toISOString() };
}

/** Local clock hour each med pass window is given at. */
export const MED_WINDOW_HOURS: Record<string, number> = { morning: 8, noon: 12, evening: 17, bedtime: 21 };

/** UTC instant of a med pass window on a local day, or null for PRN / unknown windows. */
export function windowInstant(day: string, timeWindow: string, tzOffsetMinutes: number): string | null {
  const hour = MED_WINDOW_HOURS[timeWindow];
  if (hour === undefined) return null;
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, hour) + tzOffsetMinutes * 60_000).toISOString();
}

/** Whether a leave covers a single instant. */
export function awayAt(leave: Span, iso: string): boolean {
  return leave.outAt <= iso && (!leave.endedAt || leave.endedAt > iso);
}

/** A shift counts as "away" when the resident was out at its midpoint. */
export function awayForShift(leave: Span, startMs: number, endMs: number): boolean {
  return awayAt(leave, new Date((startMs + endMs) / 2).toISOString());
}

/** Whole days away, rounded to one decimal. */
export function daysAway(outAt: string, endedAt: string): number {
  return Math.max(0, Math.round(((Date.parse(endedAt) - Date.parse(outAt)) / DAY_MS) * 10) / 10);
}

export type LeaveInput = { reason: string; outAt: string; expectedReturn?: string };

/** First problem with a leave entry, or null when it is valid. */
export function validateLeave(input: LeaveInput, nowIso: string): string | null {
  if (!isIso(input.outAt)) return "Enter when they left";
  if (Date.parse(input.outAt) > Date.parse(nowIso) + FUTURE_SLACK_MS) return "Departure time can't be in the future";
  if (!input.reason.trim()) return "Enter the reason";
  if (input.expectedReturn) {
    if (!isDay(input.expectedReturn)) return "Enter a valid expected return date";
    // Compare against the UTC day minus one so evening departures in US time zones still pass
    const earliest = new Date(Date.parse(input.outAt) - DAY_MS).toISOString().slice(0, 10);
    if (input.expectedReturn < earliest) return "Expected return is before they left";
  }
  return null;
}

/** Problem with an end-of-leave time, or null. */
export function validateEnd(outAt: string, endedAt: string, nowIso: string): string | null {
  if (!isIso(endedAt)) return "Enter the date and time";
  if (endedAt < outAt) return "That's before they left";
  if (Date.parse(endedAt) > Date.parse(nowIso) + FUTURE_SLACK_MS) return "That time is in the future";
  return null;
}

type ChecklistLike = { status: "out" | "returned" | "did_not_return" } & Partial<Record<ReturnCheck, boolean>>;

/** Return checks still open for a resident who came back. */
export function openChecks(leave: ChecklistLike): ReturnCheck[] {
  if (leave.status !== "returned") return [];
  return RETURN_CHECKS.filter((c) => !leave[c]);
}

export type MonthBucket = { label: string; start: string; end: string };

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The last `count` local calendar months ending with the month of `today`, as UTC instants. */
export function monthBuckets(today: string, count: number, tzOffsetMinutes: number): MonthBucket[] {
  const [y, m] = today.split("-").map(Number);
  const startOf = (year: number, month0: number) =>
    new Date(Date.UTC(year, month0, 1) + tzOffsetMinutes * 60_000).toISOString();
  const out: MonthBucket[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    const year = d.getUTCFullYear();
    const month0 = d.getUTCMonth();
    out.push({ label: `${MONTH_NAMES[month0]} ${String(year).slice(2)}`, start: startOf(year, month0), end: startOf(year, month0 + 1) });
  }
  return out;
}

type TrendLeave = {
  leadId: string;
  kind: LeaveKind;
  outAt: string;
  endedAt?: string;
  status: "out" | "returned" | "did_not_return";
};

export type TrendMonth = {
  label: string;
  transfers: number;
  admissions: number;
  erVisits: number;
  readmissions: number;
  leaves: number;
  /** Hospital transfers per 100 residents, or null with no census */
  ratePer100: number | null;
};

export type HospitalTrend = {
  months: TrendMonth[];
  totals: { transfers: number; readmissions: number; avgHospitalDays: number | null; ratePer100: number | null };
};

const rate = (count: number, census: number) => (census > 0 ? Math.round((count / census) * 1000) / 10 : null);

/** True when this transfer started within READMIT_DAYS of the same resident coming back from the hospital. */
function isReadmission(leave: TrendLeave, all: TrendLeave[]): boolean {
  const out = Date.parse(leave.outAt);
  return all.some((p) =>
    p !== leave && p.leadId === leave.leadId && isHospitalTransfer(p.kind) && p.status === "returned" && !!p.endedAt &&
    p.endedAt <= leave.outAt && out - Date.parse(p.endedAt) <= READMIT_DAYS * DAY_MS,
  );
}

/**
 * Monthly hospitalization numbers. `leaves` should include stays that began up to
 * READMIT_DAYS before the first month so readmissions are detected.
 */
export function hospitalTrend(leaves: TrendLeave[], months: MonthBucket[], census: number): HospitalTrend {
  let transfers = 0;
  let readmissions = 0;
  const stayDays: number[] = [];
  const rows = months.map((m): TrendMonth => {
    const inMonth = leaves.filter((l) => l.outAt >= m.start && l.outAt < m.end);
    const hosp = inMonth.filter((l) => isHospitalTransfer(l.kind));
    const readmits = hosp.filter((l) => isReadmission(l, leaves)).length;
    transfers += hosp.length;
    readmissions += readmits;
    for (const l of inMonth) if (l.kind === "hospital" && l.endedAt) stayDays.push(daysAway(l.outAt, l.endedAt));
    return {
      label: m.label,
      transfers: hosp.length,
      admissions: hosp.filter((l) => l.kind === "hospital").length,
      erVisits: hosp.filter((l) => l.kind === "er").length,
      readmissions: readmits,
      leaves: inMonth.length - hosp.length,
      ratePer100: rate(hosp.length, census),
    };
  });
  const avg = stayDays.length ? Math.round((stayDays.reduce((a, b) => a + b, 0) / stayDays.length) * 10) / 10 : null;
  // Average monthly rate across the period
  const monthlyRate = months.length ? rate(transfers / months.length, census) : null;
  return { months: rows, totals: { transfers, readmissions, avgHospitalDays: avg, ratePer100: monthlyRate } };
}
