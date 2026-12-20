import { OUTSIDE_VISIT_LABELS } from "@/convex/outsideVisitLogic.ts";
import type { OutsideVisitType, VisitState } from "@/convex/outsideVisitLogic.ts";
import { LEVEL_STYLE } from "@/lib/day.ts";

/** Calendar chip colors for outside visits, in light and dark mode. */
export const VISIT_TYPE_COLORS: Record<OutsideVisitType, string> = {
  doctor: "bg-teal-100 text-teal-800 border-teal-200 dark:bg-teal-900/40 dark:text-teal-200 dark:border-teal-800",
  specialist: "bg-indigo-100 text-indigo-800 border-indigo-200 dark:bg-indigo-900/40 dark:text-indigo-200 dark:border-indigo-800",
  dental: "bg-cyan-100 text-cyan-800 border-cyan-200 dark:bg-cyan-900/40 dark:text-cyan-200 dark:border-cyan-800",
  vision: "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-900/40 dark:text-amber-200 dark:border-amber-800",
  hearing: "bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-900/40 dark:text-rose-200 dark:border-rose-800",
};

export const VISIT_STATE_LABELS: Record<VisitState, string> = {
  upcoming: "Upcoming",
  needs_outcome: "Needs outcome",
  completed: "Completed",
  cancelled: "Cancelled",
  no_show: "No-show",
};

export const VISIT_STATE_STYLE: Record<VisitState, string> = {
  upcoming: LEVEL_STYLE.info,
  needs_outcome: LEVEL_STYLE.warn,
  completed: LEVEL_STYLE.ok,
  cancelled: "bg-muted text-muted-foreground",
  no_show: LEVEL_STYLE.bad,
};

/** Labels for every appointment type, sales ones included, for shared calendars. */
export const APPOINTMENT_TYPE_LABELS: Record<string, string> = {
  tour: "Tour",
  assessment: "Assessment",
  move_in: "Move-In",
  family_meeting: "Family Meeting",
  other: "Other",
  ...OUTSIDE_VISIT_LABELS,
};
