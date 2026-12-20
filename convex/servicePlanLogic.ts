// Pure rules for the Utah service plan (R432-270-13) and the significant change log.
// Shared by the backend, the resident page and tests.

import { addDaysToDate, reviewStatus, type ReviewStatus } from "./clinicalReviewLogic.ts";

/** R432-270-13(1): service plan developed within 7 days of admission. */
export const PLAN_DUE_DAYS = 7;
/** Service plan review cadence, kept with the 6-month reassessment. */
export const PLAN_REVIEW_DAYS = 180;
/** Responsible party must be told about a significant change within 24 hours. */
export const NOTICE_HOURS = 24;
export const MAX_PLAN_ITEMS = 50;

export type PlanItem = {
  key: string;
  service: string;
  provider: string;
  method: string;
  frequency: string;
  changeReason?: string;
  discontinued?: boolean;
};

const REQUIRED: ReadonlyArray<{ field: "service" | "provider" | "method" | "frequency"; label: string }> = [
  { field: "service", label: "service" },
  { field: "provider", label: "who provides it" },
  { field: "method", label: "how it is provided" },
  { field: "frequency", label: "how often" },
];

const same = (a: PlanItem, b: PlanItem) =>
  a.service.trim() === b.service.trim() && a.provider.trim() === b.provider.trim() &&
  a.method.trim() === b.method.trim() && a.frequency.trim() === b.frequency.trim() &&
  !!a.discontinued === !!b.discontinued;

/** Items that are new, edited or stopped compared with the last signed plan. */
export function changedItems(previous: PlanItem[] | null, items: PlanItem[]): PlanItem[] {
  if (!previous) return [];
  const prior = new Map(previous.map((i) => [i.key, i]));
  return items.filter((i) => {
    const p = prior.get(i.key);
    return !p || !same(p, i);
  });
}

/** Everything blocking the coordinator's signature. Empty means ready. */
export function planMissing(previous: PlanItem[] | null, items: PlanItem[]): string[] {
  const missing: string[] = [];
  const active = items.filter((i) => !i.discontinued);
  if (active.length === 0) missing.push("Add at least one service");
  items.forEach((item, idx) => {
    const name = item.service.trim() || `Service ${idx + 1}`;
    const blanks = REQUIRED.filter((r) => !item[r.field].trim()).map((r) => r.label);
    if (blanks.length > 0) missing.push(`${name}: add ${blanks.join(", ")}`);
  });
  for (const item of changedItems(previous, items)) {
    if (!(item.changeReason ?? "").trim()) missing.push(`${item.service.trim() || "New service"}: reason for change`);
  }
  // A stopped service that was never on a signed plan is just a deleted draft line
  const priorKeys = new Set((previous ?? []).map((i) => i.key));
  for (const item of items) {
    if (item.discontinued && !priorKeys.has(item.key)) missing.push(`${item.service.trim() || "Service"}: remove it instead of stopping it`);
  }
  return missing;
}

export type PlanDue = { status: ReviewStatus | "missing"; dueDate: string | null; detail: string };

/** First plan due 7 days after move-in; afterwards on the review cycle from the last signed plan. */
export function planDue(input: { moveInDate: string | null; lastSignedDate: string | null; reviewDueDate: string | null; today: string }): PlanDue {
  const { moveInDate, lastSignedDate, reviewDueDate, today } = input;
  if (!lastSignedDate) {
    if (!moveInDate) return { status: "missing", dueDate: null, detail: "Due within 7 days of move-in" };
    const dueDate = addDaysToDate(moveInDate, PLAN_DUE_DAYS);
    return { status: reviewStatus(dueDate, today), dueDate, detail: "Initial plan, due 7 days after move-in" };
  }
  const dueDate = reviewDueDate ?? addDaysToDate(lastSignedDate, PLAN_REVIEW_DAYS);
  return { status: reviewStatus(dueDate, today), dueDate, detail: "Service plan review" };
}

// ─── Significant change log ──────────────────────────────────────────────────

export type NoticeState = "notified" | "notified_late" | "pending" | "late";

export function noticeDeadline(observedAt: string): string {
  return new Date(new Date(observedAt).getTime() + NOTICE_HOURS * 3_600_000).toISOString();
}

export function noticeState(observedAt: string, notifiedAt: string | null, nowMs: number): NoticeState {
  const deadline = new Date(noticeDeadline(observedAt)).getTime();
  if (notifiedAt) return new Date(notifiedAt).getTime() <= deadline ? "notified" : "notified_late";
  return nowMs > deadline ? "late" : "pending";
}

/** "5h 12m left" or "3h 4m overdue" for the 24-hour notice timer. */
export function describeNoticeTimer(observedAt: string, nowMs: number): string {
  const diff = new Date(noticeDeadline(observedAt)).getTime() - nowMs;
  const mins = Math.floor(Math.abs(diff) / 60_000);
  const text = mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`;
  return diff >= 0 ? `${text} left` : `${text} overdue`;
}

export type FollowUp = { reassessed: boolean; planUpdated: boolean };

/**
 * A significant change needs a signed significant-change reassessment and a signed
 * service plan dated on or after the day of the change (R432-270-12(1)(b), -13).
 */
export function changeFollowUp(observedDate: string, signedChangeAssessmentDates: string[], signedPlanDates: string[]): FollowUp {
  return {
    reassessed: signedChangeAssessmentDates.some((d) => d >= observedDate),
    planUpdated: signedPlanDates.some((d) => d >= observedDate),
  };
}

export function isClosed(c: { notifiedAt: string | null; rnSignedAt: string | null }, followUp: FollowUp): boolean {
  return !!c.notifiedAt && !!c.rnSignedAt && followUp.reassessed && followUp.planUpdated;
}
