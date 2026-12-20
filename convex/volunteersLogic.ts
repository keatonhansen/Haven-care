// Pure rules for volunteer management, shared by the backend and the forms.

export const INTERESTS = ["visiting", "activities", "music", "crafts", "outings", "pets", "spiritual", "events", "admin", "other"] as const;
export type Interest = (typeof INTERESTS)[number];

export const INTEREST_LABELS: Record<Interest, string> = {
  visiting: "Friendly visits",
  activities: "Activities & games",
  music: "Music",
  crafts: "Arts & crafts",
  outings: "Outings",
  pets: "Pet therapy",
  spiritual: "Spiritual care",
  events: "Special events",
  admin: "Office help",
  other: "Other",
};

export const VOLUNTEER_STATUSES = ["applied", "active", "inactive"] as const;
export type VolunteerStatus = (typeof VOLUNTEER_STATUSES)[number];
export const STATUS_LABELS: Record<VolunteerStatus, string> = { applied: "Applicant", active: "Active", inactive: "Inactive" };

export const CHECK_STATUSES = ["not_started", "pending", "cleared", "failed"] as const;
export type CheckStatus = (typeof CHECK_STATUSES)[number];

/** What staff see for the check, including expiry worked out from today. */
export type CheckState = CheckStatus | "expired" | "expiring";
export const CHECK_LABELS: Record<CheckState, string> = {
  not_started: "Not started",
  pending: "In progress",
  cleared: "Cleared",
  expiring: "Expiring soon",
  expired: "Expired",
  failed: "Not cleared",
};

export const EXPIRING_DAYS = 30;
export const LIMITS = { name: 100, email: 120, phone: 30, text: 500, activity: 120, maxMinutes: 12 * 60 } as const;
export const MAX_PER_EMAIL_PER_DAY = 3;
export const MAX_SIGNUPS_PER_COMMUNITY_PER_HOUR = 20;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** The check's state today: a cleared check runs out on its expiry date. */
export function checkState(status: CheckStatus, expiresOn: string | undefined, today: string): CheckState {
  if (status !== "cleared" || !expiresOn) return status;
  const left = daysBetween(today, expiresOn);
  if (left < 0) return "expired";
  return left <= EXPIRING_DAYS ? "expiring" : "cleared";
}

/** Only a volunteer with a current, cleared check may be with residents. */
export const checkIsCurrent = (s: CheckState) => s === "cleared" || s === "expiring";

export type ProfileInput = {
  name: string;
  email?: string;
  phone?: string;
  interests: string[];
  availability?: string;
  notes?: string;
  emergencyContact?: string;
};

export function validateProfile(p: ProfileInput): string | null {
  const name = p.name.trim();
  if (!name) return "Enter the volunteer's name";
  if (name.length > LIMITS.name) return "Name is too long";
  const email = p.email?.trim();
  if (email && (email.length > LIMITS.email || !EMAIL.test(email))) return "Enter a valid email address";
  if (p.phone && p.phone.trim().length > LIMITS.phone) return "Phone number is too long";
  if (p.interests.length > INTERESTS.length || p.interests.some((i) => !(INTERESTS as readonly string[]).includes(i))) return "Unknown interest";
  for (const t of [p.availability, p.notes, p.emergencyContact]) if (t && t.length > LIMITS.text) return `Keep notes under ${LIMITS.text} characters`;
  return null;
}

/** Public sign-ups need a way to reach them back. */
export function validateSignup(p: ProfileInput): string | null {
  const base = validateProfile(p);
  if (base) return base;
  if (!p.email?.trim()) return "Please enter your email address";
  return null;
}

export type CheckInput = { status: string; clearedOn?: string; expiresOn?: string };

export function validateCheck(c: CheckInput): string | null {
  if (!(CHECK_STATUSES as readonly string[]).includes(c.status)) return "Unknown background check status";
  for (const d of [c.clearedOn, c.expiresOn]) if (d && !DAY.test(d)) return "Dates must be YYYY-MM-DD";
  if (c.status === "cleared") {
    if (!c.clearedOn) return "Enter the date the check cleared";
    if (c.expiresOn && c.expiresOn <= c.clearedOn) return "The expiry date must be after the cleared date";
  }
  return null;
}

export type HoursInput = { day: string; minutes: number; activity?: string };

export function validateHours(h: HoursInput, today: string): string | null {
  if (!DAY.test(h.day)) return "Pick the day they volunteered";
  if (h.day > today) return "You can't log hours for a future day";
  if (!Number.isInteger(h.minutes) || h.minutes < 5) return "Log at least 5 minutes";
  if (h.minutes > LIMITS.maxMinutes) return "That's more than 12 hours in one day";
  if (h.activity && h.activity.trim().length > LIMITS.activity) return "Activity is too long";
  return null;
}

/** "2h 30m", "45m" */
export function hoursText(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
}
