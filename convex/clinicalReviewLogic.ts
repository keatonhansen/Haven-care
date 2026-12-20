// Pure rules for weight-loss flags and reassessment / service plan due dates.
// Shared by the clinical dashboard, shift handoff, daily alerts and tests.

export type WeightReading = { recordedAt: string; weight: number };
export type WeightChange = { days: number; threshold: number; fromWeight: number; fromDate: string; pct: number };
export type WeightStatus = {
  latest: WeightReading | null;
  daysSinceWeight: number | null;
  weighDue: boolean;
  changes: WeightChange[];   // one per rule that had a baseline reading
  flags: WeightChange[];     // the changes that crossed the loss threshold
};

const DAY_MS = 86_400_000;
/** Monthly weights: due when the last one is older than this. */
export const WEIGH_INTERVAL_DAYS = 30;
/** Clinical rule of thumb: 5% in 30 days or 10% in 180 days is significant loss. */
export const WEIGHT_LOSS_RULES = [
  { days: 30, threshold: 5 },
  { days: 180, threshold: 10 },
] as const;
/** Monthly weights rarely land on the exact day, so allow a baseline a week older than the window. */
const BASELINE_GRACE_DAYS = 7;
/** How far back callers should read vitals to evaluate every rule. */
export const WEIGHT_LOOKBACK_DAYS = 180 + BASELINE_GRACE_DAYS + WEIGH_INTERVAL_DAYS;

export function weightStatus(readings: WeightReading[], nowMs: number): WeightStatus {
  const sorted = readings
    .filter((r) => Number.isFinite(r.weight) && r.weight > 0)
    .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
  const latest = sorted.length ? sorted[sorted.length - 1] : null;
  if (!latest) return { latest: null, daysSinceWeight: null, weighDue: true, changes: [], flags: [] };

  const latestMs = new Date(latest.recordedAt).getTime();
  const daysSinceWeight = Math.max(0, Math.floor((nowMs - latestMs) / DAY_MS));
  const changes: WeightChange[] = [];
  for (const rule of WEIGHT_LOSS_RULES) {
    const earliest = latestMs - (rule.days + BASELINE_GRACE_DAYS) * DAY_MS;
    // Baseline is the oldest reading inside the window, so the change covers as much of it as possible
    const base = sorted.find((r) => r !== latest && new Date(r.recordedAt).getTime() >= earliest && r.recordedAt < latest.recordedAt);
    if (!base) continue;
    const pct = Math.round(((latest.weight - base.weight) / base.weight) * 1000) / 10;
    changes.push({ days: rule.days, threshold: rule.threshold, fromWeight: base.weight, fromDate: base.recordedAt, pct });
  }
  return {
    latest,
    daysSinceWeight,
    weighDue: daysSinceWeight > WEIGH_INTERVAL_DAYS,
    changes,
    flags: changes.filter((c) => -c.pct >= c.threshold),
  };
}

/** e.g. "Lost 6.2% in 30 days (142 → 133 lb)" */
export function describeWeightFlag(flag: WeightChange, latestWeight: number): string {
  return `Lost ${Math.abs(flag.pct)}% in ${flag.days} days (${flag.fromWeight} → ${latestWeight} lb)`;
}

// ─── Reassessment & service plan due dates ───────────────────────────────────

export const REVIEW_KINDS = {
  reassessment: "Reassessment",
  service_plan: "Service plan review",
} as const;
export type ReviewKind = keyof typeof REVIEW_KINDS;

export const DEFAULT_INTERVAL_DAYS = 180;
export const INTERVAL_OPTIONS = [30, 90, 180, 365] as const;
/** Show a review as "due soon" this many days ahead. */
export const DUE_SOON_DAYS = 14;

export type ReviewStatus = "overdue" | "due_soon" | "ok";

export function addDaysToDate(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function reviewStatus(dueDate: string, today: string): ReviewStatus {
  if (dueDate < today) return "overdue";
  if (dueDate <= addDaysToDate(today, DUE_SOON_DAYS)) return "due_soon";
  return "ok";
}

export function daysBetween(from: string, to: string): number {
  return Math.round((new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / DAY_MS);
}

/** e.g. "Overdue by 3 days", "Due in 5 days", "Due today" */
export function describeDue(dueDate: string, today: string): string {
  const diff = daysBetween(today, dueDate);
  if (diff < 0) return `Overdue by ${-diff} day${diff === -1 ? "" : "s"}`;
  if (diff === 0) return "Due today";
  return `Due in ${diff} day${diff === 1 ? "" : "s"}`;
}

export function isValidDate(date: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(new Date(`${date}T00:00:00Z`).getTime());
}
