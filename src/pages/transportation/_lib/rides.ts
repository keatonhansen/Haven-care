import type { Doc } from "@/convex/_generated/dataModel.d.ts";

export type RideStatus = Doc<"rides">["status"];
export type RidePurpose = Doc<"rides">["purpose"];

export const PURPOSE_LABELS: Record<RidePurpose, string> = {
  medical: "Medical visit",
  outing: "Outing",
  errand: "Errand",
  other: "Other",
};

export const STATUS_LABELS: Record<RideStatus, string> = {
  scheduled: "Scheduled",
  en_route: "Out with resident",
  arrived: "At destination",
  returned: "Returned",
  cancelled: "Cancelled",
};

export const STATUS_STYLES: Record<RideStatus, string> = {
  scheduled: "bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300",
  en_route: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  arrived: "bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
  returned: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  cancelled: "bg-muted text-muted-foreground",
};

// Label for the driver's next action on a ride, or null when the ride is finished
export const NEXT_ACTION: Record<RideStatus, string | null> = {
  scheduled: "Check out",
  en_route: "Arrived",
  arrived: "Returned",
  returned: null,
  cancelled: null,
};

/** Local-day bounds as UTC ISO strings, for querying rides on a calendar day. */
export function dayRange(day: string): { start: string; end: string } {
  const start = new Date(`${day}T00:00:00`);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start: start.toISOString(), end: end.toISOString() };
}
