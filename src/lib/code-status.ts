import type { BoardFlag, StoredDirective } from "@/convex/codeStatusLogic.ts";

/** Strong colors so code status is readable at a glance in both themes. */
export const CODE_STATUS_COLORS: Record<StoredDirective, string> = {
  full_code: "bg-emerald-700 text-white",
  dnr: "bg-red-600 text-white",
  dni: "bg-orange-700 text-white",
  dnr_dni: "bg-red-700 text-white",
  comfort_care: "bg-purple-600 text-white",
  unknown: "bg-muted text-muted-foreground",
};

export const FLAG_LABELS: Record<BoardFlag, string> = {
  not_on_file: "Not on file",
  missing_order: "No provider order",
  overdue: "Review overdue",
  due_soon: "Review due soon",
  never_reviewed: "Never reviewed",
};

export const FLAG_COLORS: Record<BoardFlag, string> = {
  not_on_file: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200",
  missing_order: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200",
  overdue: "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200",
  due_soon: "bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-200",
  never_reviewed: "bg-muted text-muted-foreground",
};
