// Pure rules for CNA care charting, shared by backend queries, the UI and tests.

export const SHIFTS = ["day", "evening", "night"] as const;
export type Shift = (typeof SHIFTS)[number];

export const CARE_TYPES = [
  "bathing", "dressing", "grooming", "toileting", "mobility", "repositioning", "meal", "eating", "skin", "behavioral", "other",
] as const;
export type CareType = (typeof CARE_TYPES)[number];

/** Care plan shift choice. "any" means the item is charted on every shift. */
export const SHIFT_CHOICES = ["day", "evening", "night", "any"] as const;
export type ShiftChoice = (typeof SHIFT_CHOICES)[number];

export function shiftsForChoice(choice: ShiftChoice): Shift[] {
  return choice === "any" ? [...SHIFTS] : [choice];
}

/** Reverse of shiftsForChoice; null when a task uses a custom mix (e.g. day + evening). */
export function choiceForShifts(shifts: readonly Shift[]): ShiftChoice | null {
  if (SHIFTS.every((s) => shifts.includes(s))) return "any";
  return shifts.length === 1 ? shifts[0] : null;
}



export const PLAN_LIMITS = { intervention: 200, goal: 500, frequency: 100, instructions: 1000 } as const;

/** Returns an error message, or null when a care plan item is valid. */
export function validatePlanItem(item: { label: string; goal?: string; frequency?: string; instructions?: string }): string | null {
  if (!item.label.trim()) return "Describe the intervention";
  if (item.label.trim().length > PLAN_LIMITS.intervention) return `Keep the intervention under ${PLAN_LIMITS.intervention} characters`;
  if ((item.goal?.trim().length ?? 0) > PLAN_LIMITS.goal) return `Keep the goal under ${PLAN_LIMITS.goal} characters`;
  if ((item.frequency?.trim().length ?? 0) > PLAN_LIMITS.frequency) return `Keep the frequency under ${PLAN_LIMITS.frequency} characters`;
  if ((item.instructions?.trim().length ?? 0) > PLAN_LIMITS.instructions) return `Keep the instructions under ${PLAN_LIMITS.instructions} characters`;
  return null;
}
export type ChartStatus = "done" | "refused" | "not_needed";
export type CareOutcome = ChartStatus | "missed" | "pending";

/** Local start/end hours of each shift. Night ends at 6 AM the next day (hour 30). */
export const SHIFT_HOURS: Record<Shift, [number, number]> = { day: [6, 14], evening: [14, 22], night: [22, 30] };
export const MISSED_GRACE_MINUTES = 60;
export const MEAL_PERCENTS = [0, 25, 50, 75, 100] as const;
/** Meal intake at or below this is flagged for the nurse and surveyors */
export const POOR_INTAKE_PERCENT = 25;

/**
 * UTC ms for a shift boundary. `tzOffsetMinutes` is the browser's getTimezoneOffset()
 * (positive west of UTC), so UTC = local + offset.
 */
export function shiftBoundaryUtc(date: string, shift: Shift, edge: "start" | "end", tzOffsetMinutes: number): number {
  const [y, m, d] = date.split("-").map(Number);
  const hour = SHIFT_HOURS[shift][edge === "start" ? 0 : 1];
  return Date.UTC(y, m - 1, d, hour) + tzOffsetMinutes * 60_000;
}

/** Which shift a local time falls in. Before 6 AM belongs to the previous day's night shift. */
export function shiftAt(local: Date): { date: string; shift: Shift } {
  const hour = local.getHours();
  const day = new Date(local);
  if (hour < 6) day.setDate(day.getDate() - 1);
  const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
  const shift: Shift = hour >= 6 && hour < 14 ? "day" : hour >= 14 && hour < 22 ? "evening" : "night";
  return { date, shift };
}

/** An uncharted task becomes "missed" an hour after its shift ends. */
export function classifyCare(status: ChartStatus | null, shiftEndUtc: number, nowMs: number): CareOutcome {
  if (status) return status;
  return nowMs > shiftEndUtc + MISSED_GRACE_MINUTES * 60_000 ? "missed" : "pending";
}

/** Returns an error message, or null when the chart entry is valid. */
export function validateChart(
  type: CareType,
  entry: { status: ChartStatus; reason?: string; mealPercent?: number },
): string | null {
  if (entry.status !== "done" && !entry.reason?.trim()) {
    return entry.status === "refused" ? "Add why the resident refused" : "Add why it wasn't needed";
  }
  if (type === "meal" && entry.status === "done") {
    if (entry.mealPercent === undefined || !(MEAL_PERCENTS as readonly number[]).includes(entry.mealPercent)) {
      return "Choose how much of the meal was eaten";
    }
  }
  return null;
}

type TaskTemplate = { type: CareType; label: string; shifts: Shift[] };

/** Starter ADL list a nurse can add in one tap, then adjust. */
export const DEFAULT_TASKS: TaskTemplate[] = [
  { type: "dressing", label: "Dressing", shifts: ["day"] },
  { type: "grooming", label: "Grooming & oral care", shifts: ["day", "evening"] },
  { type: "toileting", label: "Toileting / incontinence care", shifts: ["day", "evening", "night"] },
  { type: "repositioning", label: "Reposition every 2 hours", shifts: ["night"] },
  { type: "meal", label: "Breakfast", shifts: ["day"] },
  { type: "meal", label: "Lunch", shifts: ["day"] },
  { type: "meal", label: "Dinner", shifts: ["evening"] },
  { type: "bathing", label: "Shower / bath", shifts: ["evening"] },
];
