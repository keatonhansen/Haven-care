import { v } from "convex/values";

// Pure rules for the call light log, shared by the backend, the page and the tests.

export const CALL_SOURCES = ["room", "bathroom", "pendant", "pull_cord", "other"] as const;
export type CallSource = (typeof CALL_SOURCES)[number];
export const SOURCE_LABELS: Record<CallSource, string> = {
  room: "Room button",
  bathroom: "Bathroom cord",
  pendant: "Pendant",
  pull_cord: "Hallway pull cord",
  other: "Other",
};

export const CALL_REASONS = ["toileting", "repositioning", "pain", "fall", "medication", "water_food", "company", "accidental", "other"] as const;
export type CallReason = (typeof CALL_REASONS)[number];
export const REASON_LABELS: Record<CallReason, string> = {
  toileting: "Toileting",
  repositioning: "Repositioning or transfer",
  pain: "Pain or not feeling well",
  fall: "Fall",
  medication: "Medication",
  water_food: "Water or food",
  company: "Wanted company",
  accidental: "Pressed by accident",
  other: "Other",
};

export const sourceValidator = v.union(
  v.literal("room"), v.literal("bathroom"), v.literal("pendant"), v.literal("pull_cord"), v.literal("other"),
);
export const reasonValidator = v.union(
  v.literal("toileting"), v.literal("repositioning"), v.literal("pain"), v.literal("fall"), v.literal("medication"),
  v.literal("water_food"), v.literal("company"), v.literal("accidental"), v.literal("other"),
);

export const LIMITS = { notes: 300 } as const;
/** Most open calls the live board will hold at one community. */
export const MAX_OPEN = 200;
/** A logged call can't have waited longer than this. */
export const MAX_WAIT_MINUTES = 240;
/** How far back a past call can be entered from the call system printout. */
export const MAX_BACKDATE_DAYS = 31;
/** Longest report range, and how many calls one report will read. */
export const MAX_REPORT_DAYS = 31;
export const MAX_REPORT_ROWS = 3000;
export const GOAL_CHOICES = [3, 5, 10] as const;
export const DEFAULT_GOAL_MINUTES = 5;

const DAY_MS = 86_400_000;

export const waitSeconds = (calledAt: string, answeredAt: string) =>
  Math.max(0, Math.round((Date.parse(answeredAt) - Date.parse(calledAt)) / 1000));

/** First problem with a call entered after the fact, or null when it's fine. */
export function validatePastCall(calledAt: string, answeredAt: string, nowMs: number): string | null {
  const called = Date.parse(calledAt);
  const answered = Date.parse(answeredAt);
  if (Number.isNaN(called) || Number.isNaN(answered)) return "Enter when the call started and when it was answered";
  if (answered > nowMs + 60_000) return "The answer time can't be in the future";
  if (answered < called) return "The call must be answered after it started";
  if (answered - called > MAX_WAIT_MINUTES * 60_000) return `A call can't wait longer than ${MAX_WAIT_MINUTES / 60} hours. Check the times.`;
  if (nowMs - called > MAX_BACKDATE_DAYS * DAY_MS) return `Only calls from the last ${MAX_BACKDATE_DAYS} days can be entered`;
  return null;
}

/** "45s", "4m 10s", "1h 5m". */
export function durationLabel(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m}m ${s % 60}s` : `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

export type Shift = "day" | "evening" | "night";
export const SHIFT_LABELS: Record<Shift, string> = { day: "Day (6a–2p)", evening: "Evening (2p–10p)", night: "Night (10p–6a)" };
export const shiftOfHour = (hour: number): Shift => (hour >= 6 && hour < 14 ? "day" : hour >= 14 && hour < 22 ? "evening" : "night");

export type ReportRow = {
  calledAt: string;
  responseSeconds: number;
  leadId?: string;
  residentName: string;
  answeredByName?: string;
};

export type Bucket = { count: number; avgSeconds: number; withinGoal: number };

function bucket(seconds: number[], goalSeconds: number): Bucket {
  if (seconds.length === 0) return { count: 0, avgSeconds: 0, withinGoal: 0 };
  const sum = seconds.reduce((a, b) => a + b, 0);
  return { count: seconds.length, avgSeconds: Math.round(sum / seconds.length), withinGoal: seconds.filter((s) => s <= goalSeconds).length };
}

function median(sorted: number[]): number {
  if (sorted.length === 0) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function groupBy<K extends string>(rows: ReportRow[], key: (r: ReportRow) => K | undefined) {
  const map = new Map<K, number[]>();
  for (const r of rows) {
    const k = key(r);
    if (k === undefined) continue;
    const list = map.get(k);
    if (list) list.push(r.responseSeconds);
    else map.set(k, [r.responseSeconds]);
  }
  return map;
}

/**
 * Response time report. `hourOf` turns a timestamp into the local hour (0-23),
 * so shifts follow the viewer's clock rather than UTC.
 */
export function summarize(rows: ReportRow[], goalMinutes: number, hourOf: (iso: string) => number) {
  const goal = goalMinutes * 60;
  const all = rows.map((r) => r.responseSeconds).sort((a, b) => a - b);
  const overall = bucket(all, goal);

  const hours = groupBy(rows, (r) => String(hourOf(r.calledAt)));
  const byHour = Array.from({ length: 24 }, (_, hour) => ({ hour, ...bucket(hours.get(String(hour)) ?? [], goal) }));

  const shifts = groupBy(rows, (r) => shiftOfHour(hourOf(r.calledAt)));
  const byShift = (["day", "evening", "night"] as const).map((shift) => ({ shift, ...bucket(shifts.get(shift) ?? [], goal) }));

  const residentNames = new Map(rows.map((r) => [r.leadId ?? r.residentName, r.residentName]));
  const leadIds = new Set(rows.flatMap((r) => (r.leadId ? [r.leadId] : [])));
  const byResident = [...groupBy(rows, (r) => r.leadId ?? r.residentName).entries()]
    .map(([key, s]) => ({ key, leadId: leadIds.has(key) ? key : undefined, name: residentNames.get(key) ?? key, ...bucket(s, goal) }))
    .sort((a, b) => b.count - a.count || b.avgSeconds - a.avgSeconds);

  const byStaff = [...groupBy(rows, (r) => r.answeredByName).entries()]
    .map(([name, s]) => ({ name, ...bucket(s, goal) }))
    .sort((a, b) => b.count - a.count);

  return {
    ...overall,
    medianSeconds: median(all),
    longestSeconds: all[all.length - 1] ?? 0,
    withinGoalPct: overall.count ? Math.round((overall.withinGoal / overall.count) * 100) : 0,
    byHour,
    byShift,
    byResident,
    byStaff,
  };
}
