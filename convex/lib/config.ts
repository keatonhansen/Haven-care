export const IDLE_LOCK_MS = 10 * 60 * 1000;
export const MAX_SESSION_MS = 12 * 60 * 60 * 1000;
export const MAX_PIN_FAILURES = 5;
export const BREAK_GLASS_MS = 60 * 60 * 1000;
export const MIN_BREAK_GLASS_REASON = 15;
export const LATE_AFTER_MS = 60 * 60 * 1000; // a dose is "late" 60 min after its time
export const MISSED_AFTER_MS = 4 * 60 * 60 * 1000; // and "missed" if still not recorded 4 h after
export const EARLY_LIMIT_MS = 60 * 60 * 1000; // can't record a scheduled dose more than 60 min early
export const PRN_FOLLOW_UP_MS = 60 * 60 * 1000;
export const VIEW_LOG_DEBOUNCE_MS = 60 * 1000;
export const TOTP_ISSUER = "Haven";
export const MASKED_FIELDS = ["ssn", "dateOfBirth", "diagnoses"] as const;
export type MaskedField = (typeof MASKED_FIELDS)[number];
export const SHIFTS = {
  day: { label: "Day (6a-2p)", start: "06:00", end: "14:00" },
  evening: { label: "Evening (2p-10p)", start: "14:00", end: "22:00" },
  night: { label: "Night (10p-6a)", start: "22:00", end: "06:00" },
} as const;
export type Shift = keyof typeof SHIFTS;
