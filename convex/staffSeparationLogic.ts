// R432-270-20: personnel files, including the separation date and reason, are kept 4 years.
export const RETENTION_YEARS = 4;

export const SEPARATION_REASONS = [
  { key: "resigned", label: "Resigned" },
  { key: "terminated", label: "Terminated" },
  { key: "laid_off", label: "Laid off" },
  { key: "retired", label: "Retired" },
  { key: "job_abandonment", label: "Job abandonment / no call no show" },
  { key: "end_of_contract", label: "End of temporary or seasonal work" },
  { key: "transferred", label: "Transferred to another community" },
  { key: "other", label: "Other" },
] as const;
export type SeparationReason = (typeof SEPARATION_REASONS)[number]["key"];

/** Earliest date the personnel file can be destroyed. */
export function retentionUntil(terminationDate: string): string {
  const [y, m, d] = terminationDate.split("-").map(Number);
  // Feb 29 rolls to Mar 1 in non-leap years, which keeps the file slightly longer, never shorter
  return new Date(Date.UTC(y + RETENTION_YEARS, m - 1, d)).toISOString().slice(0, 10);
}
