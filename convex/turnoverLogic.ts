// Unit turnover make-ready checklist. Each turnover (an apartment's stretch in Turnover on the
// census board, keyed by when it started) gets its own checklist, so past turnovers stay on record.
import { WATER_MAX_F, WATER_MIN_F, waterInRange } from "./buildingLogic.ts";

export const TURNOVER_STEPS = [
  { key: "walls", label: "Walls patched and painted", hint: "Holes filled, scuffs touched up, fresh paint where needed" },
  { key: "flooring", label: "Flooring", hint: "Carpet cleaned or replaced, hard floors free of trip hazards" },
  { key: "grab_bars", label: "Bathroom grab bars", hint: "Tight to the wall, no movement under load" },
  { key: "call_system", label: "Emergency call system", hint: "Every pull cord and pendant tested with the nurse station" },
  { key: "smoke_detector", label: "Smoke detector", hint: "Tested, battery or backup replaced" },
  { key: "locks", label: "Locks and keys", hint: "Rekeyed or core changed, keys and fobs accounted for" },
  { key: "windows", label: "Windows", hint: "Open, close and lock; screens and blinds intact" },
  { key: "hvac_filter", label: "HVAC filter", hint: "Filter replaced, unit heats and cools" },
  { key: "lights_outlets", label: "Lights and outlets", hint: "All bulbs working, outlets and GFCIs tested" },
  { key: "plumbing", label: "Plumbing and water temperature", hint: `No leaks or drips; hot water ${WATER_MIN_F}-${WATER_MAX_F}°F at the tap` },
  { key: "final_clean", label: "Final clean", hint: "Deep cleaned and ready to show" },
] as const;

export type TurnoverStepKey = (typeof TURNOVER_STEPS)[number]["key"];
export const TOTAL_STEPS = TURNOVER_STEPS.length;
export const WATER_STEP: TurnoverStepKey = "plumbing";
export const isStepKey = (s: string): s is TurnoverStepKey => TURNOVER_STEPS.some((t) => t.key === s);

export type StepDone = { on: string; by: string; tempF?: number; note?: string };

/** Steps done out of the 11; ready once all are done. */
export function checklistProgress(steps: Record<string, StepDone> | undefined) {
  const done = TURNOVER_STEPS.filter((s) => steps?.[s.key]).length;
  return { done, total: TOTAL_STEPS, ready: done === TOTAL_STEPS };
}

export function validateStep(step: string, tempF: number | undefined, note: string | undefined): string | null {
  if (!isStepKey(step)) return "Unknown step";
  if ((note?.length ?? 0) > 500) return "That note is too long";
  if (step === WATER_STEP) {
    if (tempF === undefined || !Number.isFinite(tempF)) return "Enter the hot water temperature at the tap";
    if (!waterInRange(tempF)) return `Hot water must be ${WATER_MIN_F}-${WATER_MAX_F}°F. Adjust it and test again.`;
  } else if (tempF !== undefined) {
    return "Temperature only goes with the plumbing step";
  }
  return null;
}
