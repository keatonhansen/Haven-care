// Pure rules for which events are urgent enough to push to staff phones.
import { INCIDENT_TYPE_LABELS, type IncidentType } from "./incidentTypes";

export const INCIDENT_LABELS = INCIDENT_TYPE_LABELS;

type Severity = "low" | "moderate" | "high" | "critical";

// These always need a manager right away, whatever severity was picked
const ALWAYS_URGENT = new Set<IncidentType>(["elopement", "death", "abuse_neglect", "resident_altercation"]);

/** Elopements, deaths, abuse and fights are always urgent; anything else at high/critical severity or with an injury. */
export function isUrgentIncident(i: { incidentType: IncidentType; severity: Severity; injuryOccurred?: boolean }): boolean {
  if (ALWAYS_URGENT.has(i.incidentType)) return true;
  if (i.severity === "high" || i.severity === "critical") return true;
  return i.injuryOccurred === true;
}
