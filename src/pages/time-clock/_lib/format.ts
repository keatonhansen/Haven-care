import { format } from "date-fns";
import { ConvexError } from "convex/values";
import type { TimesheetException } from "@/convex/timeClock.ts";

export const errorText = (err: unknown, fallback: string) =>
  err instanceof ConvexError ? (err.data as { message?: string }).message ?? fallback : fallback;

export const todayLocal = () => format(new Date(), "yyyy-MM-dd");
export const tzOffset = () => new Date().getTimezoneOffset();

/** ISO → value for <input type="datetime-local"> in the viewer's time zone. */
export const toLocalInput = (iso: string) => format(new Date(iso), "yyyy-MM-dd'T'HH:mm");
/** <input type="datetime-local"> value → ISO UTC (null when blank or invalid). */
export function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export const timeOf = (iso: string) => format(new Date(iso), "h:mm a");
export const dayLabel = (date: string) => format(new Date(`${date}T12:00:00`), "EEE, MMM d");
export const shortDay = (date: string) => format(new Date(`${date}T12:00:00`), "MMM d");

/** "07:00" → "7:00 AM" */
export const clockLabel = (hhmm: string) => format(new Date(`2000-01-01T${hhmm}:00`), "h:mm a");

export function exceptionLabel(e: TimesheetException): string {
  switch (e.kind) {
    case "late": return `Late ${e.minutes}m on ${shortDay(e.date)}`;
    case "missed_out": return `Missed clock-out ${shortDay(e.date)}`;
    case "overlong": return `Over 16 hours ${shortDay(e.date)}`;
    case "no_show": return `No punch for ${shortDay(e.date)} shift`;
    case "unscheduled": return `Unscheduled shift ${shortDay(e.date)}`;
  }
}

/** Missed punches block payroll; lateness and unscheduled time are just warnings. */
export const isBlocking = (e: TimesheetException) => e.kind === "missed_out" || e.kind === "overlong";
