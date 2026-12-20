import {
  Bath, Shirt, Sparkles, Toilet, RotateCw, UtensilsCrossed, ClipboardCheck, Footprints, Utensils, Bandage, Brain,
  type LucideIcon,
} from "lucide-react";
import type { CareType, Shift, ShiftChoice } from "@/convex/careChartingLogic.ts";

export const SHIFT_LABELS: Record<Shift, string> = { day: "Day", evening: "Evening", night: "Night" };
export const SHIFT_TIMES: Record<Shift, string> = { day: "6a – 2p", evening: "2p – 10p", night: "10p – 6a" };
export const SHIFT_CHOICE_LABELS: Record<ShiftChoice, string> = { ...SHIFT_LABELS, any: "Any shift" };

export const CARE_TYPE_LABELS: Record<CareType, string> = {
  bathing: "Bathing",
  dressing: "Dressing",
  grooming: "Grooming",
  toileting: "Toileting",
  mobility: "Mobility",
  repositioning: "Repositioning",
  meal: "Meal (track intake)",
  eating: "Eating",
  skin: "Skin",
  behavioral: "Behavioral",
  other: "Other",
};

export const CARE_TYPE_ICONS: Record<CareType, LucideIcon> = {
  bathing: Bath,
  dressing: Shirt,
  grooming: Sparkles,
  toileting: Toilet,
  mobility: Footprints,
  repositioning: RotateCw,
  meal: UtensilsCrossed,
  eating: Utensils,
  skin: Bandage,
  behavioral: Brain,
  other: ClipboardCheck,
};

export const ASSIST_LABELS: Record<string, string> = {
  independent: "Independent",
  standby: "Standby assist",
  one_assist: "1-person assist",
  two_assist: "2-person assist",
};

export const REFUSED_REASONS = ["Resident declined", "Resident asleep", "Resident upset / agitated", "Family requested"] as const;
export const NOT_NEEDED_REASONS = ["Out of building", "Done by family", "Hospital / appointment", "Already done earlier"] as const;

/** "Day", "Any shift", or "Day + Evening" for custom mixes. */
export function shiftSummary(shifts: readonly Shift[]): string {
  if (shifts.length === 3) return SHIFT_CHOICE_LABELS.any;
  return shifts.map((s) => SHIFT_LABELS[s]).join(" + ");
}
