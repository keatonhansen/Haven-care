import { v } from "convex/values";

/** Code statuses staff can set. "unknown" only exists on older records that were never filled in. */
export const CODE_STATUSES = ["full_code", "dnr", "dni", "dnr_dni", "comfort_care"] as const;
export type CodeStatus = (typeof CODE_STATUSES)[number];
export type StoredDirective = CodeStatus | "unknown";

export const codeStatusValidator = v.union(
  v.literal("full_code"), v.literal("dnr"), v.literal("dni"), v.literal("dnr_dni"), v.literal("comfort_care"),
);
export const storedDirectiveValidator = v.union(codeStatusValidator, v.literal("unknown"));

export const CODE_STATUS_LABELS: Record<StoredDirective, string> = {
  full_code: "Full Code",
  dnr: "DNR (Do Not Resuscitate)",
  dni: "DNI (Do Not Intubate)",
  dnr_dni: "DNR / DNI",
  comfort_care: "Comfort Care Only",
  unknown: "Not on file",
};

/** Short form for badges and printed lists. */
export const CODE_STATUS_SHORT: Record<StoredDirective, string> = {
  full_code: "Full Code", dnr: "DNR", dni: "DNI", dnr_dni: "DNR/DNI", comfort_care: "Comfort Care", unknown: "Not on file",
};

const DNR_DNI = new Set<StoredDirective>(["dnr", "dni", "dnr_dni"]);

/** True only for a recorded DNR, DNI, or DNR/DNI code status. Comfort care and "not on file" don't count. */
export const isDnrOrDni = (status: StoredDirective | undefined) => !!status && DNR_DNI.has(status);

export const FORM_KINDS = ["polst", "dnr_order", "living_will", "healthcare_poa", "other"] as const;
export type FormKind = (typeof FORM_KINDS)[number];
export const formKindValidator = v.union(
  v.literal("polst"), v.literal("dnr_order"), v.literal("living_will"), v.literal("healthcare_poa"), v.literal("other"),
);
export const FORM_KIND_LABELS: Record<FormKind, string> = {
  polst: "POLST (provider order)",
  dnr_order: "DNR order",
  living_will: "Living will / advance directive",
  healthcare_poa: "Healthcare power of attorney",
  other: "Other",
};

/** Forms signed by a provider that back up a limited code status. */
const ORDER_KINDS = new Set<FormKind>(["polst", "dnr_order"]);

export const DEFAULT_REVIEW_MONTHS = 12;
export const DUE_SOON_DAYS = 30;
export const LIMITS = { notes: 500, confirmedWith: 120, physician: 120, formNotes: 500, fileName: 200 } as const;

export type ReviewState = "none" | "overdue" | "due_soon" | "current";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const isDay = (s: string) => DAY_RE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

const toUtc = (day: string) => Date.parse(`${day}T00:00:00Z`);
export const daysBetween = (from: string, to: string) => Math.round((toUtc(to) - toUtc(from)) / 86_400_000);

/** Calendar math on YYYY-MM-DD, clamping to the last day of short months. */
export function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

export function reviewState(nextReview: string | undefined, today: string): ReviewState {
  if (!nextReview) return "none";
  const days = daysBetween(today, nextReview);
  if (days < 0) return "overdue";
  if (days <= DUE_SOON_DAYS) return "due_soon";
  return "current";
}

/** A limited code (anything but full code) needs a current provider order on file. */
export function needsOrder(
  status: StoredDirective | undefined,
  activeForms: { kind: FormKind; expiresOn?: string }[],
  today: string,
): boolean {
  if (!status || status === "unknown" || status === "full_code") return false;
  return !activeForms.some((f) => ORDER_KINDS.has(f.kind) && !isExpired(f.expiresOn, today));
}

export const isExpired = (expiresOn: string | undefined, today: string) => !!expiresOn && expiresOn < today;

const tooLong = (s: string | undefined, max: number) => (s?.trim().length ?? 0) > max;

export function validateReview(args: { notes?: string; confirmedWith?: string; nextReviewOn: string; today: string }): string | null {
  if (!isDay(args.today)) return "Today's date is missing";
  if (!isDay(args.nextReviewOn)) return "Pick the next review date";
  if (args.nextReviewOn <= args.today) return "The next review date must be in the future";
  if (daysBetween(args.today, args.nextReviewOn) > 366 * 2) return "Set the next review within two years";
  if (tooLong(args.notes, LIMITS.notes)) return `Notes must be ${LIMITS.notes} characters or fewer`;
  if (tooLong(args.confirmedWith, LIMITS.confirmedWith)) return `"Confirmed with" must be ${LIMITS.confirmedWith} characters or fewer`;
  return null;
}

export function validateForm(args: {
  signedOn: string; expiresOn?: string; physicianName?: string; notes?: string; fileName?: string; today: string;
}): string | null {
  if (!isDay(args.today)) return "Today's date is missing";
  if (!isDay(args.signedOn)) return "Pick the date the form was signed";
  if (args.signedOn > args.today) return "The signed date can't be in the future";
  if (args.expiresOn !== undefined) {
    if (!isDay(args.expiresOn)) return "Pick a valid expiration date";
    if (args.expiresOn <= args.signedOn) return "The expiration date must be after the signed date";
  }
  if (tooLong(args.physicianName, LIMITS.physician)) return `Provider name must be ${LIMITS.physician} characters or fewer`;
  if (tooLong(args.notes, LIMITS.formNotes)) return `Notes must be ${LIMITS.formNotes} characters or fewer`;
  if (tooLong(args.fileName, LIMITS.fileName)) return "File name is too long";
  return null;
}

export type BoardFlag = "not_on_file" | "missing_order" | "overdue" | "due_soon" | "never_reviewed";

/** What needs attention for one resident, most urgent first. */
export function boardFlags(
  status: StoredDirective | undefined,
  nextReview: string | undefined,
  activeForms: { kind: FormKind; expiresOn?: string }[],
  today: string,
): BoardFlag[] {
  if (!status || status === "unknown") return ["not_on_file"];
  const flags: BoardFlag[] = [];
  if (needsOrder(status, activeForms, today)) flags.push("missing_order");
  const state = reviewState(nextReview, today);
  if (state === "overdue") flags.push("overdue");
  else if (state === "due_soon") flags.push("due_soon");
  else if (state === "none") flags.push("never_reviewed");
  return flags;
}

const FLAG_RANK: Record<BoardFlag, number> = { not_on_file: 0, missing_order: 1, overdue: 2, never_reviewed: 3, due_soon: 4 };
export const urgency = (flags: BoardFlag[]) => (flags.length ? Math.min(...flags.map((f) => FLAG_RANK[f])) : 99);
