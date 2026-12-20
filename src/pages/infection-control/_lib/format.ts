import { format } from "date-fns";

/** "2026-11-09" → "Nov 9, 2026" */
export const dayText = (day: string) => format(new Date(`${day}T12:00:00`), "MMM d, yyyy");
