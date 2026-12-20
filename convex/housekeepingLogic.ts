// Pure scheduling rules for housekeeping and laundry, shared by queries and tests.

export type CleaningFrequency = "daily" | "twice_weekly" | "weekly";

export type CleaningPlan = {
  frequency: CleaningFrequency;
  cleaningDays: number[]; // 0 (Sun) – 6 (Sat)
  laundryDay: number;
};

/** Higher-acuity care levels get cleaned more often. */
export function defaultFrequency(careLevel: string | undefined): CleaningFrequency {
  const level = (careLevel ?? "").toLowerCase();
  if (level.includes("memory") || level.includes("skilled") || level.includes("nursing")) return "daily";
  if (level.includes("independent")) return "weekly";
  return "twice_weekly";
}

/** Spread default cleaning days across Mon–Fri so the work isn't all on one day. */
function spreadDay(seed: string): number {
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return (hash % 5) + 1; // Mon (1) – Fri (5)
}

export function defaultPlan(seed: string, careLevel: string | undefined): CleaningPlan {
  const frequency = defaultFrequency(careLevel);
  const first = spreadDay(seed);
  const cleaningDays =
    frequency === "daily" ? [0, 1, 2, 3, 4, 5, 6] : frequency === "twice_weekly" ? [first, ((first + 2) % 5) + 1] : [first];
  return { frequency, cleaningDays: [...new Set(cleaningDays)].sort((a, b) => a - b), laundryDay: first };
}

/** A resident's saved plan, or the care-level default when none has been set. */
export function effectivePlan(
  custom: { frequency: CleaningFrequency; cleaningDays: number[]; laundryDay?: number } | undefined,
  seed: string,
  careLevel: string | undefined,
): CleaningPlan {
  const fallback = defaultPlan(seed, careLevel);
  return custom
    ? { frequency: custom.frequency, cleaningDays: custom.cleaningDays, laundryDay: custom.laundryDay ?? fallback.laundryDay }
    : fallback;
}

export function isCleaningDue(plan: CleaningPlan, weekday: number): boolean {
  return plan.frequency === "daily" || plan.cleaningDays.includes(weekday);
}

/** Weekday (0–6) of a YYYY-MM-DD calendar day, independent of server timezone. */
export function weekdayOf(date: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Date must be YYYY-MM-DD");
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** Twice-weekly plans need exactly two days; weekly needs one. */
export function validateDays(frequency: CleaningFrequency, days: number[]): string | null {
  const unique = [...new Set(days)];
  if (unique.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) return "Choose valid days";
  if (frequency === "weekly" && unique.length !== 1) return "Weekly cleaning needs exactly one day";
  if (frequency === "twice_weekly" && unique.length !== 2) return "Twice-weekly cleaning needs exactly two days";
  return null;
}
