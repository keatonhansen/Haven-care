import { format } from "date-fns";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api.js";
import type { Level, PmInput, SurveyInput } from "@/convex/maintOverviewLogic.ts";

type OverviewResult = NonNullable<FunctionReturnType<typeof api.maintOverview.overview>>;
export type OverviewData = Extract<OverviewResult, { tasks: unknown }>;

/** Hot water readings are UTC instants; everything else is already a calendar day. */
export const toLocalDay = (value: string | null) => (value && value.length > 10 ? format(new Date(value), "yyyy-MM-dd") : value);

/** Shows a record's date: a time for instants, the day otherwise. */
export const whenText = (value: string) =>
  value.length > 10 ? format(new Date(value), "MMM d, yyyy h:mm a") : format(new Date(`${value}T12:00:00`), "MMM d, yyyy");

export function surveyInput(data: OverviewData, today: string): SurveyInput {
  const tasks: PmInput[] = data.tasks.map((t) => ({
    key: t.key, name: t.name, group: t.group, days: t.days, months: t.months, source: t.source, lastDay: toLocalDay(t.lastDone),
  }));
  return {
    today, nowMs: Date.now(), tasks, water: data.water, drills: data.drills, providers: data.providers,
    vehicles: data.vehicles, trainings: data.trainings,
  };
}

/** Fixed light tints: the app palette stays light in dark mode, so dark-only tints are unreadable. */
export const LEVEL_TINT: Record<Level, string> = {
  red: "bg-red-50 text-red-800 border-red-200",
  amber: "bg-amber-50 text-amber-900 border-amber-200",
  green: "bg-emerald-50 text-emerald-800 border-emerald-200",
};
export const LEVEL_DOT: Record<Level, string> = { red: "bg-red-500", amber: "bg-amber-500", green: "bg-emerald-500" };
export const LEVEL_WORD: Record<Level, string> = { red: "Action needed", amber: "Watch", green: "Ready" };
