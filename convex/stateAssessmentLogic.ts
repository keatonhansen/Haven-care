// Pure rules for the Utah Type I/II resident assessment (R432-270-3(3), -12, -18(1) and the
// AL Nursing Guidelines). Shared by the backend, the resident page and tests.

import { addDaysToDate, reviewStatus, type ReviewStatus } from "./clinicalReviewLogic.ts";

export const ASSESSMENT_TYPES = {
  initial: "Initial (before move-in)",
  six_month: "6-month",
  significant_change: "Significant change",
} as const;
export type AssessmentType = keyof typeof ASSESSMENT_TYPES;

/** R432-270-12(1): at least every six months. */
export const REASSESS_DAYS = 180;

export const ADL_LEVELS = { independent: "Independent", assistance: "Assistance", dependent: "Dependent" } as const;
export type AdlLevel = keyof typeof ADL_LEVELS;

/** R432-270-3(1): the ADLs the state form scores one by one. */
export const ADL_ITEMS = [
  { key: "grooming", label: "Personal grooming" },
  { key: "oral_hygiene", label: "Oral hygiene / denture care" },
  { key: "dressing", label: "Dressing" },
  { key: "toileting", label: "Toileting" },
  { key: "bathing", label: "Bathing" },
  { key: "eating", label: "Eating at mealtime" },
  { key: "ambulation", label: "Ambulation / mobility" },
  { key: "transfers", label: "Transfers" },
] as const;

export const CONTINENCE = {
  bowel_bladder: "Continent of bowel and bladder",
  bowel_only: "Continent of bowel only",
  bladder_only: "Continent of bladder only",
  neither: "Incontinent of bowel and bladder",
} as const;
export type Continence = keyof typeof CONTINENCE;

/** R432-270-18(3)–(9): who handles medications. */
export const MED_LEVELS = {
  self_administer: { label: "Self-administer", detail: "No help needed; may keep medications in own room" },
  self_direct: { label: "Self-direct", detail: "Recognizes medications; staff may open containers and remind" },
  family: { label: "Family / designated person", detail: "Family administers and must sign a waiver" },
  staff: { label: "Staff administer (delegated)", detail: "Staff give medications under nurse delegation" },
  agency: { label: "Home health or hospice", detail: "Agency staff administer medications" },
} as const;
export type MedLevel = keyof typeof MED_LEVELS;

/** AL Nursing Guidelines: who is responsible for each task must be in the assessment. */
export const NURSING_TASKS = [
  { key: "insulin", label: "Blood sugar checks and insulin" },
  { key: "injections", label: "Other injections" },
  { key: "catheter", label: "Foley or suprapubic catheter" },
  { key: "wound", label: "Wound care" },
  { key: "feeding_tube", label: "Feeding tube" },
  { key: "ostomy", label: "Colostomy / ostomy care" },
] as const;

export const RESPONSIBLE = {
  not_applicable: "Not needed",
  resident: "Resident (assessed independent)",
  family: "Family",
  facility_nurse: "Facility RN / LPN",
  home_health: "Home health",
  hospice: "Hospice",
} as const;
export type Responsible = keyof typeof RESPONSIBLE;

export const SIDE_RAILS = { none: "None", half_rail: "Half side rail", bed_cane: "Bed cane" } as const;
export type SideRail = keyof typeof SIDE_RAILS;

export const CRITERIA = {
  type_i: "Meets admission criteria for an Assisted Living Type I facility",
  type_ii: "Meets admission criteria for an Assisted Living Type II facility",
} as const;
export type Criteria = keyof typeof CRITERIA;

/** R432-270-3(10): licensed health care professionals who may sign. */
export const CREDENTIALS = { RN: "Registered nurse", APRN: "Advanced practice RN", PA: "Physician assistant", MD: "Physician" } as const;
export type Credential = keyof typeof CREDENTIALS;

export type AssessmentDraft = {
  assessmentType: AssessmentType;
  assessmentDate: string;
  levels: Record<string, AdlLevel>;
  narratives: Record<string, string>;
  continence?: Continence;
  medicationLevel?: MedLevel;
  familyWaiverOnFile?: boolean;
  nursingTasks: Record<string, Responsible>;
  sideRail?: SideRail;
  sideRailCognitiveOk?: boolean;
  sideRailEntrapmentChecked?: boolean;
  weightLbs?: number;
  criteria?: Criteria;
};

type AreaCheck = (d: AssessmentDraft) => boolean;
const has = (d: AssessmentDraft, key: string) => (d.narratives[key] ?? "").trim().length > 0;
const leveled = (d: AssessmentDraft, keys: readonly string[]) => keys.every((k) => d.levels[k] !== undefined);

/** The 12 areas of R432-270-3(3), in rule order. `narrative` names the free-text box for the area. */
export const STATE_AREAS: ReadonlyArray<{ key: string; letter: string; label: string; narrative: string; complete: AreaCheck }> = [
  { key: "communication", letter: "a", label: "Ability to communicate", narrative: "communication", complete: (d) => leveled(d, ["communication"]) },
  { key: "assistive_devices", letter: "b", label: "Assistive devices", narrative: "assistive_devices", complete: (d) => has(d, "assistive_devices") },
  { key: "continence", letter: "c", label: "Continence", narrative: "continence", complete: (d) => d.continence !== undefined },
  { key: "leisure", letter: "d", label: "Leisure patterns and interests", narrative: "leisure", complete: (d) => has(d, "leisure") },
  { key: "diagnoses", letter: "e", label: "Related medical diagnoses", narrative: "diagnoses", complete: (d) => has(d, "diagnoses") },
  { key: "medication", letter: "f", label: "Medication use and ability to self-medicate", narrative: "medication", complete: (d) => d.medicationLevel !== undefined },
  { key: "memory", letter: "g", label: "Memory and daily decision-making", narrative: "memory", complete: (d) => leveled(d, ["decisions"]) && has(d, "memory") },
  { key: "mood", letter: "h", label: "Mood and behavior patterns", narrative: "mood", complete: (d) => has(d, "mood") },
  { key: "adls", letter: "i", label: "Physical functioning and ADLs", narrative: "adls", complete: (d) => leveled(d, ADL_ITEMS.map((i) => i.key)) },
  { key: "prosthetics", letter: "j", label: "Prosthetics", narrative: "prosthetics", complete: (d) => has(d, "prosthetics") },
  {
    key: "special_treatments", letter: "k", label: "Special treatments and procedures", narrative: "special_treatments",
    complete: (d) => NURSING_TASKS.every((t) => d.nursingTasks[t.key] !== undefined) && d.sideRail !== undefined,
  },
  { key: "weight", letter: "l", label: "Weight loss", narrative: "weight", complete: (d) => d.weightLbs !== undefined && d.weightLbs > 0 },
];

export const LEVEL_KEYS = new Set<string>(["communication", "decisions", ...ADL_ITEMS.map((i) => i.key)]);
export const NARRATIVE_KEYS = new Set<string>(STATE_AREAS.map((a) => a.narrative));
export const TASK_KEYS = new Set<string>(NURSING_TASKS.map((t) => t.key));

/** Everything that must be fixed before a licensed professional can sign. Empty means ready. */
export function missingForSigning(d: AssessmentDraft): string[] {
  const missing = STATE_AREAS.filter((a) => !a.complete(d)).map((a) => `(${a.letter}) ${a.label}`);
  if (d.sideRail && d.sideRail !== "none") {
    if (d.sideRailCognitiveOk === undefined) missing.push("Side rail: cognitive ability to use it");
    if (!d.sideRailEntrapmentChecked) missing.push("Side rail: bed entrapment risk check");
  }
  // R432-270-18(6)(b): family who give medications must sign a waiver
  if (d.medicationLevel === "family" && !d.familyWaiverOnFile) missing.push("Family medication waiver on file");
  if (!d.criteria) missing.push("Type I / Type II criteria statement");
  return missing;
}

/** Type I residents can't depend on staff for more than this many ADLs (R432-270-4). */
export const TYPE_I_MAX_DEPENDENT_ADLS = 3;

export function dependentAdlCount(levels: Record<string, AdlLevel>): number {
  return ADL_ITEMS.filter((i) => levels[i.key] === "dependent").length;
}

/** A Type I resident with more than 3 dependent ADLs no longer fits Type I. */
export function exceedsTypeIDependency(d: Pick<AssessmentDraft, "criteria" | "levels">): boolean {
  return d.criteria === "type_i" && dependentAdlCount(d.levels) > TYPE_I_MAX_DEPENDENT_ADLS;
}

export function areasComplete(d: AssessmentDraft): number {
  return STATE_AREAS.filter((a) => a.complete(d)).length;
}

export type AssessmentDue = {
  status: ReviewStatus | "missing";
  dueDate: string | null;
  detail: string;
};

/**
 * R432-270-12(1): signed before admission and every six months after the last signed one.
 * A signed significant-change assessment restarts the six-month clock.
 */
export function assessmentDue(input: { moveInDate: string | null; latestSignedDate: string | null; today: string }): AssessmentDue {
  const { moveInDate, latestSignedDate, today } = input;
  if (!latestSignedDate) {
    if (!moveInDate) return { status: "missing", dueDate: null, detail: "No signed state assessment. Required before move-in." };
    const status = reviewStatus(moveInDate, today);
    return {
      status,
      dueDate: moveInDate,
      detail: moveInDate <= today ? "Moved in without a signed state assessment" : "Required before move-in",
    };
  }
  const dueDate = addDaysToDate(latestSignedDate, REASSESS_DAYS);
  return { status: reviewStatus(dueDate, today), dueDate, detail: "6-month reassessment" };
}

export function emptyDraft(today: string, type: AssessmentType): AssessmentDraft {
  return { assessmentType: type, assessmentDate: today, levels: {}, narratives: {}, nursingTasks: {} };
}
