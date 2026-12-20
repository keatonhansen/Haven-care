import { format } from "date-fns";

/** Today as YYYY-MM-DD in the user's own timezone. */
export const localToday = () => format(new Date(), "yyyy-MM-dd");

/** A YYYY-MM-DD calendar day for display, read at local noon so it never shifts a day. */
export const displayDate = (day: string) => format(new Date(`${day}T12:00:00`), "MMM d, yyyy");

/** Badge colors for overdue / due soon / fine statuses. */
export const LEVEL_STYLE = {
  bad: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
  warn: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
  ok: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400",
  info: "bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300",
} as const;
