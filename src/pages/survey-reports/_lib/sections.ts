import type { FunctionReturnType } from "convex/server";
import { format, parseISO } from "date-fns";
import { plural } from "@/lib/plural.ts";
import type { api } from "@/convex/_generated/api.js";
import type { ReportSection } from "@/lib/survey-export.ts";

type MedData = FunctionReturnType<typeof api.surveyReports.getMedicationExceptions>;
type CountData = FunctionReturnType<typeof api.surveyReports.getControlledCountReport>;
type IncidentData = FunctionReturnType<typeof api.surveyReports.getIncidentReport>;
type StaffData = FunctionReturnType<typeof api.surveyReports.getStaffTrainingReport>;
type AuditData = FunctionReturnType<typeof api.surveyReports.getAuditTrail>;
type CareData = FunctionReturnType<typeof api.surveyReports.getCareExceptions>;

const SHIFT_NAMES: Record<string, string> = { day: "Day", evening: "Evening", night: "Night" };
const CARE_OUTCOMES: Record<string, string> = { missed: "Missed", refused: "Refused", poor_intake: "Poor intake" };

export function careSection(d: CareData): ReportSection {
  const t = d.totals;
  return {
    title: "Personal Care (ADL) Exceptions",
    summary: [
      `${plural(t.expected, "care task")} due`,
      `Charted ${t.completionRate ?? "-"}%`,
      `${t.missed} missed`, `${t.refused} refused`, `${t.notNeeded} not needed`, `${plural(t.poorIntake, "meal")} at 25% or less`,
      "Missed = not charted within 1 hour after the shift ended",
    ],
    head: ["Date", "Shift", "Resident", "Unit", "Care task", "Outcome", "Reason", "Charted", "By"],
    body: d.rows.map((r) => [
      day(r.date), SHIFT_NAMES[r.shift] ?? r.shift, r.residentName, r.unitNumber ?? "", r.taskLabel,
      CARE_OUTCOMES[r.outcome] ?? r.outcome,
      r.outcome === "poor_intake" ? `Ate ${r.mealPercent}%` : r.reason ?? (r.outcome === "missed" ? "No chart entry" : ""),
      time(r.chartedAt), r.staffName ?? "",
    ]),
    emptyText: "All scheduled personal care was charted in this period.",
  };
}

export const OUTCOME_LABELS: Record<string, string> = { late: "Late", missed: "Missed", refused: "Refused", held: "Held" };
export const WINDOW_LABELS: Record<string, string> = { morning: "Morning (8a)", noon: "Noon (12p)", evening: "Evening (5p)", bedtime: "Bedtime (9p)" };
export const CERT_STATUS_LABELS: Record<string, string> = {
  current: "Current", expiring: "Expiring", expired: "EXPIRED", missing: "Missing", on_file: "On file",
};
export const ORIENTATION_LABELS: Record<string, string> = {
  complete: "Complete", in_progress: "In progress", overdue: "OVERDUE", not_recorded: "Not recorded",
};

const time = (iso: string | null) => (iso ? format(new Date(iso), "MMM d h:mm a") : "");
const day = (d: string) => format(parseISO(d.slice(0, 10)), "MMM d, yyyy");
const yesNo = (b: boolean) => (b ? "Yes" : "No");
const label = (s: string) => s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

export function medicationSection(d: MedData): ReportSection {
  const t = d.totals;
  return {
    title: "Medication Administration Exceptions",
    summary: [
      plural(t.scheduled, "scheduled dose"),
      `On-time rate ${t.onTimeRate ?? "-"}%`,
      `${t.late} late`, `${t.missed} missed`, `${t.refused} refused`, `${t.held} held`,
      "Late = charted more than 60 minutes after the scheduled pass time",
    ],
    head: ["Date", "Pass", "Resident", "Unit", "Medication", "Outcome", "Charted", "By", "Note"],
    body: d.rows.map((r) => [
      day(r.date), WINDOW_LABELS[r.timeWindow] ?? r.timeWindow, r.residentName, r.unitNumber ?? "",
      `${r.medName} ${r.dose}${r.isControlled ? " (C)" : ""}`, OUTCOME_LABELS[r.outcome] ?? r.outcome,
      time(r.administeredAt), r.staffName ?? "", r.note ?? (r.outcome === "missed" ? "No MAR entry" : ""),
    ]),
    emptyText: "No late, missed, refused or held doses in this period.",
  };
}

export function controlledSection(d: CountData): ReportSection {
  const t = d.totals;
  return {
    title: "Controlled Substance Count Discrepancies",
    summary: [`${plural(t.counts, "count")} recorded`, plural(t.discrepancies, "discrepancy", "discrepancies"), `${t.open} open`, `${t.resolved} resolved`],
    head: ["Counted", "Shift", "Resident", "Medication", "Expected", "Actual", "Counted by", "Witness", "Explanation", "Status", "Resolution"],
    body: d.rows.map((r) => [
      time(r.countedAt), label(r.shift), r.residentName, r.medName, String(r.expectedCount), String(r.actualCount),
      r.countedBy, r.witnessName ?? "", r.note ?? "", r.status === "resolved" ? "Resolved" : "OPEN",
      r.resolvedBy ? `${r.resolvedBy}, ${time(r.resolvedAt)}: ${r.resolutionNote ?? ""}` : "",
    ]),
    emptyText: "All controlled substance counts matched in this period.",
  };
}

export function incidentSection(d: IncidentData): ReportSection {
  const t = d.totals;
  const byType = Object.entries(t.byType).map(([k, n]) => `${label(k)} ${n}`).join(", ");
  return {
    title: "Incident Summary",
    summary: [
      plural(t.total, "incident"), `${t.open} not closed`, `${t.withInjury} with injury`,
      `${t.notificationGaps} high-severity or injury incidents missing physician/family notice`,
      ...(byType ? [byType] : []),
    ],
    head: ["Date", "Resident", "Type", "Severity", "Status", "Description", "Immediate action", "Injury", "MD notified", "Family notified", "Reported by"],
    body: d.rows.map((r) => [
      `${day(r.incidentDate)}${r.incidentTime ? ` ${r.incidentTime}` : ""}`, r.residentName, label(r.incidentType), label(r.severity),
      label(r.status), r.description, r.immediateAction ?? "", yesNo(r.injuryOccurred),
      yesNo(r.physicianNotified), yesNo(r.familyNotified), r.reportedBy,
    ]),
    emptyText: "No incidents reported in this period.",
  };
}

export function staffSection(d: StaffData, year: number): ReportSection {
  const t = d.totals;
  return {
    title: `Staff Certifications and Training (${year})`,
    summary: [
      `${t.staff} active staff`, plural(t.expiredCerts, "expired certification"), `${t.expiringCerts} expiring within 60 days`,
      `${t.trainingComplete} of ${t.staff} completed all annual topics`, `${plural(t.orientationOverdue, "orientation")} overdue`,
    ],
    head: ["Staff", "Role", "Hire date", ...d.certTypes.map((c) => c.label), "Annual topics", "Hours", "Orientation"],
    body: d.rows.map((r) => [
      r.name, label(r.role), r.hireDate ? day(r.hireDate) : "",
      ...d.certTypes.map((c) => {
        const cert = r.certs[c.key];
        if (!cert) return "Missing";
        return `${CERT_STATUS_LABELS[cert.status] ?? cert.status}${cert.expiryDate ? ` (${cert.expiryDate})` : ""}`;
      }),
      `${r.topicsComplete}/${r.topicsTotal}`, String(r.trainingHours), ORIENTATION_LABELS[r.orientationStatus] ?? r.orientationStatus,
    ]),
    emptyText: "No active staff found.",
  };
}

/** Compact JSON for before/after columns */
function changes(before: string | null, after: string | null) {
  const parse = (s: string | null): Record<string, unknown> => {
    if (!s) return {};
    try {
      const v: unknown = JSON.parse(s);
      return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  };
  const b = parse(before);
  const a = parse(after);
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])];
  return keys.map((k) => `${k}: ${b[k] === undefined ? "" : JSON.stringify(b[k])} -> ${a[k] === undefined ? "" : JSON.stringify(a[k])}`).join("\n");
}

export function auditSection(d: AuditData): ReportSection {
  return {
    title: "Audit Trail",
    summary: [plural(d.rows.length, "recorded change"), "Each entry shows who made the change, when, and the values before and after"],
    head: ["When", "Who", "Action", "Record", "What happened", "Before -> After"],
    body: d.rows.map((r) => [
      format(new Date(r.at), "MMM d, yyyy h:mm a"), r.userEmail ? `${r.userName} (${r.userEmail})` : r.userName,
      r.action, r.resourceLabel ?? label(r.resourceType), r.description, changes(r.before, r.after),
    ]),
    emptyText: "No changes recorded in this period.",
  };
}
