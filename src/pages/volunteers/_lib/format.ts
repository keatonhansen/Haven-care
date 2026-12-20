import type { CheckState } from "@/convex/volunteersLogic.ts";

export const CHECK_BADGE: Record<CheckState, string> = {
  not_started: "bg-secondary text-secondary-foreground",
  pending: "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300",
  cleared: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300",
  expiring: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
  expired: "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300",
  failed: "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300",
};

/** YYYY-MM-01 of the viewer's current month. */
export function monthStartLocal(today: string) {
  return `${today.slice(0, 7)}-01`;
}
