import { format } from "date-fns";

/** "2026-11" → "November 2026". */
export const monthLabel = (m: string) => format(new Date(`${m}-15T12:00:00`), "MMMM yyyy");
