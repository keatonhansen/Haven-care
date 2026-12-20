// Pure rules for Utah medication oversight (R432-270-19): 6-month regimen review,
// nurse co-sign of staff-entered medication changes, fridge temperatures and discharge returns.
// Shared by the backend, the UI and tests.

import { addDaysToDate, reviewStatus, type ReviewStatus } from "./clinicalReviewLogic.ts";

/** Medication regimen reviewed by an RN or pharmacist at least every 6 months. */
export const MED_REVIEW_DAYS = 180;
/** A nurse co-signs medication changes entered by other staff within 72 hours. */
export const COSIGN_HOURS = 72;
/** Refrigerated medications are kept between 36 and 46 °F. */
export const FRIDGE_MIN_F = 36;
export const FRIDGE_MAX_F = 46;

/** Roles whose own medication entries need no co-sign; they also co-sign for others. */
export const NURSE_ROLES = new Set(["nursing", "clinical"]);
/** Roles allowed to co-sign (corporate clinical leadership included). */
export const COSIGN_ROLES = new Set(["nursing", "clinical", "corporate"]);

export const needsCosign = (role: string | undefined) => !role || !NURSE_ROLES.has(role);

const HOUR_MS = 3_600_000;

export type DeadlineState = "signed" | "signed_late" | "pending" | "overdue";

export function cosignDeadline(enteredAt: string): string {
  return new Date(new Date(enteredAt).getTime() + COSIGN_HOURS * HOUR_MS).toISOString();
}

export function cosignState(enteredAt: string, signedAt: string | null, nowMs: number): DeadlineState {
  const deadline = new Date(cosignDeadline(enteredAt)).getTime();
  if (signedAt) return new Date(signedAt).getTime() <= deadline ? "signed" : "signed_late";
  return nowMs > deadline ? "overdue" : "pending";
}

/** "41h 5m left" or "3h overdue" against any deadline. */
export function describeDeadline(deadlineIso: string, nowMs: number): string {
  const diff = new Date(deadlineIso).getTime() - nowMs;
  const mins = Math.floor(Math.abs(diff) / 60_000);
  const text = mins >= 60 ? `${Math.floor(mins / 60)}h${mins % 60 ? ` ${mins % 60}m` : ""}` : `${mins}m`;
  return diff >= 0 ? `${text} left` : `${text} overdue`;
}

// ─── Medication change summaries ─────────────────────────────────────────────

const TRACKED = ["name", "dose", "route", "frequency", "type", "timeWindows", "instructions"] as const;
type Tracked = (typeof TRACKED)[number];
export type MedFields = { [K in Tracked]?: K extends "timeWindows" ? string[] : string };

const LABELS: Record<Tracked, string> = {
  name: "name", dose: "dose", route: "route", frequency: "frequency", type: "type", timeWindows: "times", instructions: "instructions",
};

const show = (v: string | string[] | undefined) => (Array.isArray(v) ? v.join(", ") : v ?? "").trim() || "none";

/** Human summary of what changed, e.g. "dose 5 mg → 10 mg; times morning → morning, bedtime". Empty when nothing clinical changed. */
export function describeMedChange(before: MedFields, patch: MedFields): string {
  const parts: string[] = [];
  for (const key of TRACKED) {
    if (!(key in patch) || patch[key] === undefined) continue;
    if (show(before[key]) === show(patch[key])) continue;
    parts.push(`${LABELS[key]} ${show(before[key])} → ${show(patch[key])}`);
  }
  return parts.join("; ");
}

// ─── 6-month medication review ───────────────────────────────────────────────

export type MedReviewDue = { status: ReviewStatus | "missing"; dueDate: string | null; detail: string };

/** First review within 6 months of move-in, then every 6 months from the last one. */
export function medReviewDue(input: { moveInDate: string | null; lastReviewDate: string | null; today: string }): MedReviewDue {
  const { moveInDate, lastReviewDate, today } = input;
  if (lastReviewDate) {
    const dueDate = addDaysToDate(lastReviewDate, MED_REVIEW_DAYS);
    return { status: reviewStatus(dueDate, today), dueDate, detail: "6-month medication review" };
  }
  if (!moveInDate) return { status: "missing", dueDate: null, detail: "No review on file" };
  const dueDate = addDaysToDate(moveInDate, MED_REVIEW_DAYS);
  return { status: reviewStatus(dueDate, today), dueDate, detail: "First review, due 6 months after move-in" };
}

// ─── Fridge temperatures ─────────────────────────────────────────────────────

export const fridgeInRange = (tempF: number) => tempF >= FRIDGE_MIN_F && tempF <= FRIDGE_MAX_F;

export function isValidTemp(tempF: number) {
  return Number.isFinite(tempF) && tempF > -20 && tempF < 120;
}

// ─── Discharge medication returns ────────────────────────────────────────────

export const DISPOSITIONS = {
  sent_with_resident: "Sent with resident",
  returned_to_family: "Released to family / responsible party",
  returned_to_pharmacy: "Returned to pharmacy",
  destroyed: "Destroyed",
} as const;
export type Disposition = keyof typeof DISPOSITIONS;

/** What a return record still needs. Controlled or destroyed medications need a witness. */
export function dispositionMissing(input: {
  disposition: Disposition; quantity: string; receivedBy: string; witnessName: string; isControlled: boolean;
}): string[] {
  const missing: string[] = [];
  if (!input.quantity.trim()) missing.push("Quantity");
  if (input.disposition !== "destroyed" && !input.receivedBy.trim()) missing.push("Who received it");
  if ((input.disposition === "destroyed" || input.isControlled) && !input.witnessName.trim()) missing.push("Witness");
  return missing;
}
