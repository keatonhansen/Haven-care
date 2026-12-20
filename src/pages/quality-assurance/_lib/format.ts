import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api.js";
import { format, parseISO } from "date-fns";

export type QaOverview = NonNullable<FunctionReturnType<typeof api.qa.overview>>;
export type QuarterRow = QaOverview["quarters"][number];

export function quarterLabel(q: string): string {
  return `Q${q.slice(-1)} ${q.slice(0, 4)}`;
}

export function dayLabel(day: string): string {
  return format(parseISO(day), "MMM d, yyyy");
}

export const REVIEW_BADGE: Record<QuarterRow["reviewStatus"], { label: string; className: string }> = {
  signed: { label: "Signed", className: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400" },
  in_progress: { label: "Quarter in progress", className: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400" },
  due: { label: "Review due", className: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400" },
  overdue: { label: "Overdue", className: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400" },
};

export const MEETING_BADGE: Record<QuarterRow["meetingStatus"], { label: string; className: string }> = {
  held: { label: "Meeting held", className: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400" },
  due: { label: "Meeting due", className: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400" },
  missed: { label: "No meeting", className: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400" },
};
