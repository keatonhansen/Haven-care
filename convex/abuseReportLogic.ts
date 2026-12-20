// Suspected abuse, neglect or exploitation (UCA 26B-6-205): who was told, when, and the report numbers.

export const NO_RETALIATION_NOTICE =
  "Utah law (UCA 26B-6-205) protects anyone who reports suspected abuse, neglect or exploitation in good faith. " +
  "No staff member, resident or family member may be fired, disciplined, threatened or treated differently for making a report.";

export const APS_PHONE = "1-800-371-7897";

export type AbuseReport = {
  incidentType: string;
  apsReportNumber?: string;
  apsReportedAt?: string;
  apsReporterName?: string;
  lawEnforcementAgency?: string;
  lawEnforcementReportNumber?: string;
};

/** What the APS / law-enforcement report section still needs. Empty when complete or not an abuse report. */
export function abuseReportMissing(r: AbuseReport, nowMs: number): string[] {
  if (r.incidentType !== "abuse_neglect") return [];
  const missing: string[] = [];
  if (!r.apsReportNumber?.trim()) missing.push("APS report number");
  const at = r.apsReportedAt ? new Date(r.apsReportedAt).getTime() : NaN;
  if (Number.isNaN(at)) missing.push("Date and time reported to APS");
  else if (at > nowMs + 5 * 60_000) missing.push("APS report time can't be in the future");
  if (!r.apsReporterName?.trim()) missing.push("Who made the report");
  // Law enforcement is optional, but an agency without a report number (or the reverse) is half a record
  if (!!r.lawEnforcementAgency?.trim() !== !!r.lawEnforcementReportNumber?.trim()) missing.push("Law enforcement agency and report number");
  return missing;
}
