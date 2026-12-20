import { addMonths, format, startOfMonth } from "date-fns";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api.js";
import type { ShoutoutValue } from "@/convex/shoutoutsLogic.ts";

export type Board = NonNullable<FunctionReturnType<typeof api.shoutouts.board>>;

/** UTC instants bounding the viewer's local calendar month. */
export function monthRange(month: Date) {
  const start = startOfMonth(month);
  return { from: start.toISOString(), to: addMonths(start, 1).toISOString() };
}

export const monthLabel = (month: Date) => format(month, "MMMM yyyy");

export const VALUE_STYLE: Record<ShoutoutValue, string> = {
  teamwork: "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300",
  compassion: "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300",
  above_and_beyond: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
  reliability: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300",
  safety: "bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-300",
  positivity: "bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-300",
};

export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("") || "?";
