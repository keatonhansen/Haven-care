// The resident safety facts, shared by the resident safety header and the shift handoff rows.

export type SafetyKey = "codeStatus" | "allergies" | "diet" | "fallRisk" | "mobility" | "evacuation";

export const SAFETY_LABELS: Record<SafetyKey, string> = {
  codeStatus: "Code status",
  allergies: "Allergies",
  diet: "Diet / texture",
  fallRisk: "Fall risk",
  mobility: "Mobility",
  evacuation: "Evacuation",
};

// Code status, allergies and fall risk are what a responder needs first, so they always show,
// even on the compact phone strip and on every handoff row.
export const CRITICAL_FIELDS: SafetyKey[] = ["codeStatus", "allergies", "fallRisk"];
export const OTHER_FIELDS: SafetyKey[] = ["diet", "mobility", "evacuation"];
