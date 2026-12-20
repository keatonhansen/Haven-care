import { format } from "date-fns";

/** "Nov 8, 3:40 PM" in the viewer's time zone. */
export const whenText = (iso: string) => format(new Date(iso), "MMM d, h:mm a");

/** "Nov 12" for a YYYY-MM-DD day. */
export const dayText = (day: string) => format(new Date(`${day}T12:00:00`), "MMM d");

/** "3 days" / "5 hours" between two instants. */
export function durationText(fromIso: string, toIso: string): string {
  const hours = Math.max(0, (Date.parse(toIso) - Date.parse(fromIso)) / 3_600_000);
  if (hours < 24) {
    const h = Math.max(1, Math.round(hours));
    return `${h} hour${h === 1 ? "" : "s"}`;
  }
  const d = Math.round(hours / 24);
  return `${d} day${d === 1 ? "" : "s"}`;
}

/** Value for <input type="datetime-local"> right now. */
export const nowLocalInput = () => format(new Date(), "yyyy-MM-dd'T'HH:mm");
