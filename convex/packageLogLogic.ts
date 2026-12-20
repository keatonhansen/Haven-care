// Pure rules for the package and mail log, shared by the backend and the forms.

export const PACKAGE_KINDS = ["package", "mail", "perishable", "other"] as const;
export type PackageKind = (typeof PACKAGE_KINDS)[number];

export const KIND_LABELS: Record<PackageKind, string> = {
  package: "Package",
  mail: "Mail",
  perishable: "Perishable / cold",
  other: "Other",
};

export const CARRIERS = ["usps", "ups", "fedex", "amazon", "dhl", "courier", "other"] as const;
export type Carrier = (typeof CARRIERS)[number];

export const CARRIER_LABELS: Record<Carrier, string> = {
  usps: "USPS",
  ups: "UPS",
  fedex: "FedEx",
  amazon: "Amazon",
  dhl: "DHL",
  courier: "Courier / hand delivered",
  other: "Other",
};

export const LIMITS = { description: 200, tracking: 60, storedAt: 60, handedTo: 80, note: 300, maxPieces: 99 } as const;
/** Most items the "waiting" list will hold at one community. */
export const MAX_WAITING = 500;
/** Waiting longer than this many days gets flagged so it isn't forgotten. */
export const OVERDUE_DAYS = 3;

export type ReceiveInput = {
  kind: string;
  carrier: string;
  description?: string;
  trackingNumber?: string;
  pieces: number;
  storedAt?: string;
};

const has = <T extends string>(list: readonly T[], s: string): s is T => (list as readonly string[]).includes(s);
const len = (s: string | undefined) => s?.trim().length ?? 0;

/** First problem with a received item, or null when it's fine. */
export function validateReceive(input: ReceiveInput): string | null {
  if (!has(PACKAGE_KINDS, input.kind)) return "Pick what kind of item it is";
  if (!has(CARRIERS, input.carrier)) return "Pick the carrier";
  if (!Number.isInteger(input.pieces) || input.pieces < 1 || input.pieces > LIMITS.maxPieces) {
    return `Pieces must be a whole number from 1 to ${LIMITS.maxPieces}`;
  }
  if (len(input.description) > LIMITS.description) return `Keep the description under ${LIMITS.description} characters`;
  if (len(input.trackingNumber) > LIMITS.tracking) return "That tracking number is too long";
  if (len(input.storedAt) > LIMITS.storedAt) return "Keep the storage spot short";
  return null;
}

/** First problem with a hand-off, or null when it's fine. */
export function validateHandoff(input: { handedTo: string; note?: string }): string | null {
  if (!input.handedTo.trim()) return "Say who picked it up";
  if (len(input.handedTo) > LIMITS.handedTo) return "Keep the name short";
  if (len(input.note) > LIMITS.note) return `Keep the note under ${LIMITS.note} characters`;
  return null;
}

/** Whole days an item has waited at the desk. */
export function daysWaiting(receivedAt: string, nowMs: number): number {
  return Math.max(0, Math.floor((nowMs - Date.parse(receivedAt)) / 86_400_000));
}

export const isOverdue = (receivedAt: string, nowMs: number) => daysWaiting(receivedAt, nowMs) >= OVERDUE_DAYS;

/** The family portal note for a new arrival, e.g. "A package from Amazon arrived for Mom at the front desk." */
export function familyNoteText(input: { kind: PackageKind; carrier: Carrier; pieces: number; firstName: string; description?: string }): string {
  const what = input.kind === "mail"
    ? (input.pieces > 1 ? `${input.pieces} pieces of mail` : "Some mail")
    : input.pieces > 1 ? `${input.pieces} ${input.kind === "perishable" ? "perishable deliveries" : "packages"}` : `A ${input.kind === "perishable" ? "perishable delivery" : "package"}`;
  const from = input.carrier === "other" || input.carrier === "courier" ? "" : ` from ${CARRIER_LABELS[input.carrier]}`;
  const desc = input.description?.trim() ? ` (${input.description.trim()})` : "";
  return `${what}${from}${desc} arrived for ${input.firstName} at the front desk. We'll make sure it gets to them.`;
}
