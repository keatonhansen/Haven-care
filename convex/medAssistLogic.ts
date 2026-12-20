// eMAR rules for Utah medication assistance levels (R432-270-19) and structured refusals.

export const MED_ASSIST_LEVELS = {
  self_administer: { label: "Self-administer", detail: "Keeps and takes own medications. Staff only observe or remind." },
  self_direct: { label: "Self-direct", detail: "Knows their medications. Staff may open containers and remind." },
  family: { label: "Family-designated", detail: "A designated family member gives medications. Waiver must be on file." },
  total_assist: { label: "Total assist", detail: "Trained staff give every medication." },
} as const;
export type MedAssistLevel = keyof typeof MED_ASSIST_LEVELS;
export const MED_ASSIST_KEYS = Object.keys(MED_ASSIST_LEVELS) as MedAssistLevel[];

export const REFUSAL_REASONS = {
  declined: "Resident declined",
  asleep: "Asleep / couldn't wake",
  nausea: "Nausea or vomiting",
  side_effects: "Worried about side effects",
  swallowing: "Trouble swallowing",
  out_of_building: "Out of the building",
  npo: "NPO / procedure",
  other: "Other",
} as const;
export type RefusalReason = keyof typeof REFUSAL_REASONS;

export type DoseStatus = "given" | "refused" | "held" | "na";

/**
 * Why a dose can't be charted as entered, or null when it can.
 * Unset level isn't blocked so existing passes keep working; the eMAR shows a warning instead.
 */
export function doseBlocker(input: {
  level: MedAssistLevel | undefined;
  familyWaiverOnFile: boolean;
  status: DoseStatus;
  note: string | undefined;
  refusalReason: RefusalReason | undefined;
}): string | null {
  const note = input.note?.trim() ?? "";
  if (input.status === "refused" && !input.refusalReason) return "Pick a refusal reason";
  if (input.status === "refused" && input.refusalReason === "other" && !note) return "Describe the refusal in the note";
  if (input.status === "given") {
    if (input.level === "family" && !input.familyWaiverOnFile) return "Family-designated medications need the family waiver on file first";
    if (input.level === "family" && !note) return "Note which family member gave it";
    if (input.level === "self_administer" && !note) return "This resident self-administers. Note what you observed or reminded";
  }
  return null;
}

/** Label for the "given" button: staff observe rather than give for self-administering residents. */
export function givenLabel(level: MedAssistLevel | undefined): string {
  if (level === "self_administer") return "Observed taking";
  if (level === "family") return "Given by family";
  return "Given";
}
