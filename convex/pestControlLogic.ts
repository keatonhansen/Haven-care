// Pest control program rules (R432-270-25(3)): the program must be run by a licensed
// contractor or a certified employee, so we track each provider's license and every visit.

export const PEST_AREAS = [
  "Kitchen", "Dining room", "Resident rooms", "Common areas", "Laundry", "Trash and dumpster",
  "Storage", "Memory care", "Offices", "Exterior perimeter",
] as const;

export const PESTS = ["Ants", "Cockroaches", "Mice or rats", "Spiders", "Bed bugs", "Flies", "Wasps or bees", "Other"] as const;

export const ACTIVITY_LEVELS = ["none", "low", "moderate", "high"] as const;
export type ActivityLevel = (typeof ACTIVITY_LEVELS)[number];
export const ACTIVITY_LABEL: Record<ActivityLevel, string> = { none: "No activity", low: "Low", moderate: "Moderate", high: "High" };

export type ProviderKind = "contractor" | "employee";

/** A license expiring within this many days shows a warning. */
export const EXPIRY_WARNING_DAYS = 60;
export const MAX_TEXT = 160;
export const MAX_NOTES = 1000;
export const MAX_PROVIDERS = 25;

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const dayMs = 86_400_000;
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / dayMs);

export type LicenseStatus = { level: "expired" | "expiring" | "ok"; daysLeft: number };

/** Expired after the expiry day; a warning in the last 60 days. */
export function licenseStatus(expires: string, today: string): LicenseStatus {
  const daysLeft = daysBetween(today, expires);
  if (daysLeft < 0) return { level: "expired", daysLeft };
  if (daysLeft <= EXPIRY_WARNING_DAYS) return { level: "expiring", daysLeft };
  return { level: "ok", daysLeft };
}

export function licenseText(s: LicenseStatus): string {
  if (s.level === "expired") return `Expired ${-s.daysLeft} day${s.daysLeft === -1 ? "" : "s"} ago`;
  if (s.daysLeft === 0) return "Expires today";
  if (s.level === "expiring") return `Expires in ${s.daysLeft} day${s.daysLeft === 1 ? "" : "s"}`;
  return "Current";
}

export type ProviderInput = { kind: ProviderKind; name: string; company?: string; licenseNumber: string; licenseExpires: string; phone?: string };

export function validateProvider(p: ProviderInput): string | null {
  if (!p.name.trim()) return "Enter the provider's name";
  if (p.name.length > MAX_TEXT || (p.company?.length ?? 0) > MAX_TEXT || (p.phone?.length ?? 0) > 40) return "That entry is too long";
  if (!p.licenseNumber.trim()) return p.kind === "contractor" ? "Enter the license number" : "Enter the certification number";
  if (p.licenseNumber.length > 60) return "That license number is too long";
  if (!isDate(p.licenseExpires)) return "Enter the expiration date";
  return null;
}

export type VisitInput = { serviceDate: string; areas: string[]; pests: string[]; activity: string; findings?: string; treatment?: string; followUp?: string };

export function validateVisit(v: VisitInput, latestAllowed: string): string | null {
  if (!isDate(v.serviceDate) || v.serviceDate < "2000-01-01") return "Enter the service date";
  if (v.serviceDate > latestAllowed) return "The service date can't be in the future";
  if (v.areas.length === 0) return "Pick at least one area treated or inspected";
  if (v.areas.some((a) => !(PEST_AREAS as readonly string[]).includes(a))) return "Unknown area";
  if (v.pests.some((p) => !(PESTS as readonly string[]).includes(p))) return "Unknown pest";
  if (!(ACTIVITY_LEVELS as readonly string[]).includes(v.activity)) return "Pick the activity level";
  if (v.activity === "none" && v.pests.length > 0) return "Pick an activity level for the pests found";
  if ([v.findings, v.treatment, v.followUp].some((t) => (t?.length ?? 0) > MAX_NOTES)) return "Notes are too long";
  return null;
}
