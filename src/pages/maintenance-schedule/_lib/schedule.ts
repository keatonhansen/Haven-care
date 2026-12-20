import { format } from "date-fns";
import type { PmTaskRow } from "@/convex/pmSchedule.ts";
import { needsAttention, taskStatus } from "@/convex/pmScheduleLogic.ts";
import type { PmLevel, PmSource, PmStatus } from "@/convex/pmScheduleLogic.ts";

export type ScheduledTask = PmTaskRow & { lastDay: string | null; status: PmStatus };

export const localToday = () => format(new Date(), "yyyy-MM-dd");

/** Hot water readings are UTC instants; everything else is already a calendar day. */
const toLocalDay = (value: string | null) => (value && value.length > 10 ? format(new Date(value), "yyyy-MM-dd") : value);

export function withStatus(tasks: PmTaskRow[], today: string): ScheduledTask[] {
  return tasks.map((t) => {
    const lastDay = toLocalDay(t.lastDone);
    return { ...t, lastDay, status: taskStatus({ months: t.months ?? undefined }, t.days, lastDay, today) };
  });
}

export function summarize(tasks: ScheduledTask[]) {
  const count = (levels: PmLevel[]) => tasks.filter((t) => levels.includes(t.status.level)).length;
  return { overdue: count(["overdue"]), never: count(["never"]), soon: count(["soon"]), ok: count(["ok", "seasonal"]) };
}

export const isAttention = (t: ScheduledTask) => needsAttention(t.status.level);

export const LEVEL_STYLE: Record<PmLevel, string> = {
  overdue: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
  never: "bg-destructive/10 text-destructive",
  soon: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
  ok: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400",
  seasonal: "bg-muted text-muted-foreground",
};

export const LEVEL_BAR: Record<PmLevel, string> = {
  overdue: "bg-red-500",
  never: "bg-red-300 dark:bg-red-800",
  soon: "bg-amber-400",
  ok: "bg-emerald-500",
  seasonal: "bg-muted-foreground/30",
};

export const SOURCE_LINK: Record<PmSource, { label: string; to: string }> = {
  water: { label: "Hot water log", to: "/building-safety?tab=water" },
  fire_drill: { label: "Fire drill log", to: "/building-safety?tab=drills" },
  disaster_drill: { label: "Drill log", to: "/building-safety?tab=drills" },
  pest: { label: "Pest control log", to: "/pest-control" },
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const seasonText = (months: number[]) => `${MONTHS[months[0] - 1]}–${MONTHS[months[months.length - 1] - 1]}`;

/** "Every 30 days", "Weekly", "Yearly" and so on. */
export function everyText(days: number): string {
  const named: Record<number, string> = { 1: "Daily", 7: "Weekly", 14: "Every 2 weeks", 30: "Monthly", 90: "Quarterly", 180: "Every 6 months", 365: "Yearly" };
  return named[days] ?? `Every ${days} days`;
}

export const displayDate = (day: string) => format(new Date(`${day}T12:00:00`), "MMM d, yyyy");
