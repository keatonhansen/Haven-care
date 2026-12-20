import { format } from "date-fns";
import type { CleaningFrequency } from "@/convex/housekeepingLogic.ts";

export const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
export const DAY_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

export const FREQUENCY_LABELS: Record<CleaningFrequency, string> = {
  daily: "Daily",
  twice_weekly: "Twice a week",
  weekly: "Weekly",
};

export const SKIP_REASONS = ["Resident declined", "Resident asleep", "Resident out", "Do not disturb", "Ran out of time"] as const;

export const todayString = () => format(new Date(), "yyyy-MM-dd");

/** "Mon & Thu", or "Every day" for daily plans. */
export function describeDays(frequency: CleaningFrequency, days: number[]): string {
  if (frequency === "daily") return "Every day";
  return days.map((d) => DAY_SHORT[d]).join(" & ");
}
