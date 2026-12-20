// Pure rules for transfer/discharge notices (Utah R432-270-11).
import { addDays } from "./qaLogic";

/** Facility-initiated notices must be delivered at least 30 days before the move. */
export const NOTICE_DAYS = 30;
/** The resident or responsible person has 5 calendar days from receipt to request a conference. */
export const CONFERENCE_REQUEST_DAYS = 5;

/** Default contact printed on notices. Staff can edit it per notice (e.g. the county ombudsman). */
export const UTAH_OMBUDSMAN =
  "Utah Long-Term Care Ombudsman Program, Utah Dept. of Health and Human Services, 195 North 1950 West, Salt Lake City, UT 84116 · Phone 801-538-3910 or toll-free 877-424-4640 · Fax 801-538-4395";

export const DISCHARGE_REASONS = [
  "needs_not_met", "health_safety", "nonpayment", "rules_violation", "facility_closure", "resident_choice", "other",
] as const;
export type DischargeReason = (typeof DISCHARGE_REASONS)[number];

export const DISCHARGE_REASON_LABELS: Record<DischargeReason, string> = {
  needs_not_met: "The facility can no longer meet the resident's needs",
  health_safety: "The resident's health or safety, or that of others, is at risk",
  nonpayment: "Nonpayment of charges",
  rules_violation: "Failure to follow written facility rules",
  facility_closure: "The facility is closing",
  resident_choice: "Resident's own choice",
  other: "Other",
};

/** Allowed reasons for giving fewer than 30 days notice. */
export const SHORT_NOTICE_REASONS = ["urgent_medical", "under_30_days", "safety_risk"] as const;
export type ShortNoticeReason = (typeof SHORT_NOTICE_REASONS)[number];
export const SHORT_NOTICE_LABELS: Record<ShortNoticeReason, string> = {
  urgent_medical: "Urgent medical needs require a sooner move",
  under_30_days: "Resident has lived here less than 30 days",
  safety_risk: "Health or safety of people in the facility is at risk",
};

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function conferenceDeadline(noticeDate: string): string {
  return addDays(noticeDate, CONFERENCE_REQUEST_DAYS);
}

/** Earliest move date for a full-length notice. */
export const addNoticeDays = (noticeDate: string) => addDays(noticeDate, NOTICE_DAYS);

/** Facility-initiated moves follow the notice rules; a resident's own choice does not. */
export const isFacilityInitiated = (reason: DischargeReason) => reason !== "resident_choice";

type NoticeDraft = {
  reason: DischargeReason;
  reasonDetails: string;
  noticeDate: string;
  effectiveDate: string;
  shortNoticeReason?: ShortNoticeReason;
  deliveredTo: string;
};

/** First reason a notice cannot be issued, or null when it is valid. */
export function noticeProblem(n: NoticeDraft): string | null {
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (!day.test(n.noticeDate) || !day.test(n.effectiveDate)) return "Pick the notice date and the move date";
  if (n.effectiveDate < n.noticeDate) return "The move date cannot be before the notice date";
  if (!n.reasonDetails.trim()) return "Explain the reason in plain words the resident will understand";
  if (!n.deliveredTo.trim()) return "Who received the notice?";
  if (isFacilityInitiated(n.reason) && daysBetween(n.noticeDate, n.effectiveDate) < NOTICE_DAYS && !n.shortNoticeReason) {
    return `Give at least ${NOTICE_DAYS} days notice, or pick the reason a shorter notice is allowed`;
  }
  return null;
}

type NoticeState = {
  reason: DischargeReason;
  noticeDate: string;
  status: "active" | "completed" | "rescinded";
  ombudsmanSentAt?: string;
  conferenceRequestedDate?: string;
  conferenceHeldDate?: string;
  transitionPrepDone?: boolean;
};

/** Open follow-ups on an active notice, in the order they should be done. */
export function noticeFollowUps(n: NoticeState, today: string): string[] {
  if (n.status !== "active") return [];
  const out: string[] = [];
  if (isFacilityInitiated(n.reason) && !n.ombudsmanSentAt) out.push("Send the ombudsman a copy (due the same day as the notice)");
  if (n.conferenceRequestedDate && !n.conferenceHeldDate) out.push("Hold the requested conference");
  if (!n.transitionPrepDone) out.push("Document transition preparation and orientation");
  if (!n.conferenceRequestedDate && today <= conferenceDeadline(n.noticeDate)) {
    out.push(`Conference request window open until ${conferenceDeadline(n.noticeDate)}`);
  }
  return out;
}

/** The ombudsman copy is late once the notice day has passed without it. */
export function isOmbudsmanLate(n: NoticeState, today: string): boolean {
  return n.status === "active" && isFacilityInitiated(n.reason) && !n.ombudsmanSentAt && today > n.noticeDate;
}
