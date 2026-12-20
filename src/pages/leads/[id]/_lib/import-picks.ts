import { guessTimeWindows, isPrnOrder, mapRoute, type Extraction, type MedEntry } from "@/convex/chartImportLogic.ts";

export type MedDraft = MedEntry & { checked: boolean; onEmar: boolean };

export type ClinicalPicks = {
  meds: MedDraft[];
  signedOrder: boolean;
  vitals: Set<number>;
  noteOn: boolean;
  note: string;
};

/** Starting picks for the review: meds already on the eMAR start unchecked; vitals and the summary start checked. */
export function initialPicks(ex: Extraction | null, activeMedNames: string[]): ClinicalPicks {
  const active = new Set(activeMedNames);
  const meds = (ex?.medications ?? []).map((m): MedDraft => {
    const prn = isPrnOrder(m.frequency, m.instructions);
    const onEmar = active.has(m.name.toLowerCase().trim());
    return {
      name: m.name, dose: m.dose ?? "", route: mapRoute(m.route), frequency: m.frequency ?? "",
      type: prn ? "prn" : "scheduled", timeWindows: prn ? [] : guessTimeWindows(m.frequency),
      instructions: m.instructions, prescriber: m.prescriber, checked: !onEmar, onEmar,
    };
  });
  return {
    meds,
    signedOrder: false,
    vitals: new Set((ex?.vitals ?? []).map((_, i) => i)),
    noteOn: !!ex?.clinicalSummary,
    note: ex?.clinicalSummary ?? "",
  };
}

/** How many clinical items the Apply button will chart. */
export function clinicalCount(p: ClinicalPicks): number {
  return p.meds.filter((m) => m.checked).length + p.vitals.size + (p.noteOn && p.note.trim() ? 1 : 0);
}
