import { format } from "date-fns";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";

export type Call = Doc<"call_lights">;

export const timeOf = (iso: string) => format(new Date(iso), "h:mm a");
export const dateTimeOf = (iso: string) => format(new Date(iso), "MMM d, h:mm a");

/** UTC instants for the local days from `fromDay` through `toDay` ("2026-11-11"). */
export function daysRange(fromDay: string, toDay: string): { startIso: string; endIso: string } {
  const start = new Date(`${fromDay}T00:00:00`);
  const end = new Date(`${toDay}T00:00:00`);
  end.setDate(end.getDate() + 1);
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

/** Local "YYYY-MM-DD" for n days before today. */
export function dayBefore(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return format(d, "yyyy-MM-dd");
}

export type WaitTone = "ok" | "warn" | "late";

/** Green while under the goal, amber up to twice the goal, red after. */
export function waitTone(seconds: number, goalMinutes: number): WaitTone {
  if (seconds <= goalMinutes * 60) return "ok";
  return seconds <= goalMinutes * 120 ? "warn" : "late";
}

export const TONE_TEXT: Record<WaitTone, string> = {
  ok: "text-emerald-700 dark:text-emerald-400",
  warn: "text-amber-700 dark:text-amber-400",
  late: "text-red-700 dark:text-red-400",
};

export const TONE_CARD: Record<WaitTone, string> = {
  ok: "border-emerald-300 dark:border-emerald-800",
  warn: "border-amber-300 bg-amber-50/50 dark:border-amber-700 dark:bg-amber-950/20",
  late: "border-red-400 bg-red-50/60 dark:border-red-800 dark:bg-red-950/30",
};

/** The team's response goal, remembered per browser. */
const GOAL_KEY = "callLightGoalMinutes";
export function readGoal(fallback: number): number {
  const n = Number(window.localStorage.getItem(GOAL_KEY));
  return Number.isFinite(n) && n > 0 ? n : fallback;
}
export const saveGoal = (minutes: number) => window.localStorage.setItem(GOAL_KEY, String(minutes));

/** "datetime-local" input value for a moment, in local time. */
export const toLocalInput = (ms: number) => format(new Date(ms), "yyyy-MM-dd'T'HH:mm");
