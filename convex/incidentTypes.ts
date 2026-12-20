import { v } from "convex/values";

// Single source of truth for incident types, shared by the backend and every page.
export const INCIDENT_TYPES = [
  "fall", "medication_error", "behavioral", "elopement", "injury", "environmental",
  "death", "resident_altercation", "abuse_neglect", "restraint", "other",
] as const;
export type IncidentType = (typeof INCIDENT_TYPES)[number];

export const INCIDENT_TYPE_LABELS: Record<IncidentType, string> = {
  fall: "Fall",
  medication_error: "Medication Error",
  behavioral: "Behavioral",
  elopement: "Elopement",
  injury: "Injury",
  environmental: "Environmental",
  death: "Death",
  resident_altercation: "Fight / Altercation",
  abuse_neglect: "Suspected Abuse, Neglect or Exploitation",
  restraint: "Restraint Use",
  other: "Other",
};

/** Types the state expects to hear about, with what staff must do. */
export const STATE_REPORTABLE: Partial<Record<IncidentType, string>> = {
  death: "Notify the family, physician and licensing per policy. Unexpected or unusual deaths must be reported to the Department.",
  abuse_neglect: "Report right away to Adult Protective Services (1-800-371-7897) and law enforcement as Utah law requires.",
  restraint: "Restraints are only allowed with a physician order and documented alternatives. Record the order, type, duration and monitoring.",
  resident_altercation: "Separate residents, check for injuries, and notify families and physicians. Report to APS if it involves abuse.",
};

export const incidentTypeValidator = v.union(
  v.literal("fall"), v.literal("medication_error"), v.literal("behavioral"), v.literal("elopement"),
  v.literal("injury"), v.literal("environmental"), v.literal("death"), v.literal("resident_altercation"),
  v.literal("abuse_neglect"), v.literal("restraint"), v.literal("other"),
);
