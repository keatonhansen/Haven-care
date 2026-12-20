import { format, formatDistanceToNowStrict } from "date-fns";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { REASON_LABELS } from "@/convex/visitorLogLogic.ts";

export type Visit = Doc<"visitor_logs">;

export const timeOf = (iso: string) => format(new Date(iso), "h:mm a");
export const dateTimeOf = (iso: string) => format(new Date(iso), "MMM d, h:mm a");
export const sinceLabel = (iso: string) => formatDistanceToNowStrict(new Date(iso));

/** Local midnight today, as UTC ISO, for "signed in on an earlier day" checks. */
export function startOfTodayIso(): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

/** UTC instants bounding one local calendar day ("2026-11-11"). */
export function dayRange(day: string): { startIso: string; endIso: string } {
  const start = new Date(`${day}T00:00:00`);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

/** How long a finished visit lasted, e.g. "1h 25m". */
export function durationLabel(v: Pick<Visit, "signedInAt" | "signedOutAt">): string {
  if (!v.signedOutAt) return "";
  const mins = Math.max(0, Math.round((Date.parse(v.signedOutAt) - Date.parse(v.signedInAt)) / 60000));
  const h = Math.floor(mins / 60);
  return h ? `${h}h ${mins % 60}m` : `${mins}m`;
}

export const reasonLabel = (v: Pick<Visit, "reason">) => REASON_LABELS[v.reason];
