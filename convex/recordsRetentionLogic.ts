import { RETENTION_YEARS, retentionUntil } from "./staffSeparationLogic";

// Utah R432-270-20: personnel and resident records are kept 4 years after an employee leaves
// or a resident is discharged. The same rule (and date math) covers both.

export { RETENTION_YEARS };
export const keepUntil = (endDate: string) => retentionUntil(endDate.slice(0, 10));

export type RetentionStatus = "keep" | "eligible" | "no_date";

/** "keep" until the date passes; "no_date" when the leave/discharge date was never recorded. */
export function retentionStatus(endDate: string | undefined, today: string): RetentionStatus {
  if (!endDate || !/^\d{4}-\d{2}-\d{2}/.test(endDate)) return "no_date";
  return keepUntil(endDate) <= today ? "eligible" : "keep";
}

/** Safe file and folder names inside the ZIP. */
export const safeName = (s: string) =>
  [...s].map((c) => (c.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(c) ? "_" : c)).join("")
    .replace(/_+/g, "_").replace(/\s+/g, " ").trim().slice(0, 120) || "file";
