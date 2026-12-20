// Pure rules for quarterly incident review, QA committee meetings and grievances.
import { INCIDENT_TYPE_LABELS, STATE_REPORTABLE, type IncidentType } from "./incidentTypes";

/** Reviews of a finished quarter are due this many days after it ends. */
export const REVIEW_GRACE_DAYS = 30;
/** Facility goal for answering a grievance (policy, not a state deadline). */
export const GRIEVANCE_RESPONSE_DAYS = 7;

export type Quarter = `${number}-Q${1 | 2 | 3 | 4}`;

export function quarterOf(day: string): Quarter {
  const [y, m] = day.split("-").map(Number);
  return `${y}-Q${(Math.floor((m - 1) / 3) + 1) as 1 | 2 | 3 | 4}`;
}

export function isQuarter(q: string): q is Quarter {
  return /^\d{4}-Q[1-4]$/.test(q);
}

/** First and last calendar day of a quarter, as YYYY-MM-DD. */
export function quarterRange(q: Quarter): { start: string; end: string } {
  const [y, n] = [Number(q.slice(0, 4)), Number(q.slice(-1))];
  const startMonth = (n - 1) * 3 + 1;
  const lastDay = new Date(Date.UTC(y, startMonth + 2, 0)).getUTCDate();
  const pad = (x: number) => String(x).padStart(2, "0");
  return { start: `${y}-${pad(startMonth)}-01`, end: `${y}-${pad(startMonth + 2)}-${pad(lastDay)}` };
}

export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function previousQuarter(q: Quarter): Quarter {
  const [y, n] = [Number(q.slice(0, 4)), Number(q.slice(-1))];
  return n === 1 ? `${y - 1}-Q4` : `${y}-Q${(n - 1) as 1 | 2 | 3}`;
}

/** The current quarter followed by the n-1 before it. */
export function recentQuarters(today: string, n: number): Quarter[] {
  const out: Quarter[] = [quarterOf(today)];
  while (out.length < n) out.push(previousQuarter(out[out.length - 1]));
  return out;
}

export type ReviewStatus = "signed" | "in_progress" | "due" | "overdue";

/** A quarter can be signed while running, is due once it ends, and overdue 30 days later. */
export function reviewStatus(q: Quarter, today: string, signed: boolean): ReviewStatus {
  if (signed) return "signed";
  const { end } = quarterRange(q);
  if (today <= end) return "in_progress";
  return today > addDays(end, REVIEW_GRACE_DAYS) ? "overdue" : "due";
}

export type MeetingStatus = "held" | "due" | "missed";

/** At least one QA committee meeting per quarter (R432-270-5). */
export function meetingStatus(q: Quarter, today: string, held: boolean): MeetingStatus {
  if (held) return "held";
  return today > quarterRange(q).end ? "missed" : "due";
}

/** The committee needs the administrator and a health care professional. */
export function meetingProblem(m: { administratorName: string; healthProfessionalName: string; topics: string }): string | null {
  if (!m.administratorName.trim()) return "Record the administrator who attended";
  if (!m.healthProfessionalName.trim()) return "Record the health care professional who attended";
  if (!m.topics.trim()) return "Add what the committee reviewed";
  return null;
}

type SummaryIncident = {
  incidentType: IncidentType;
  severity: string;
  status: string;
  injuryOccurred?: boolean;
  signedOffAt?: string;
};

export type QuarterSummary = {
  total: number;
  byType: { type: IncidentType; label: string; count: number }[];
  medicationErrors: number;
  injuries: number;
  stateReportable: number;
  notSignedOff: number;
  openActions: number;
};

export function summarizeQuarter(incidents: SummaryIncident[], actions: { done: boolean }[]): QuarterSummary {
  const counts = new Map<IncidentType, number>();
  for (const i of incidents) counts.set(i.incidentType, (counts.get(i.incidentType) ?? 0) + 1);
  return {
    total: incidents.length,
    byType: [...counts.entries()]
      .map(([type, count]) => ({ type, label: INCIDENT_TYPE_LABELS[type], count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    medicationErrors: counts.get("medication_error") ?? 0,
    injuries: incidents.filter((i) => i.injuryOccurred).length,
    stateReportable: incidents.filter((i) => STATE_REPORTABLE[i.incidentType]).length,
    notSignedOff: incidents.filter((i) => !i.signedOffAt).length,
    openActions: actions.filter((a) => !a.done).length,
  };
}

export function grievanceDue(receivedDate: string): string {
  return addDays(receivedDate, GRIEVANCE_RESPONSE_DAYS);
}

export function isGrievanceOverdue(g: { status: string; receivedDate: string }, today: string): boolean {
  return g.status !== "resolved" && today > grievanceDue(g.receivedDate);
}
