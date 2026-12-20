import type { Level, TrainingState } from "@/convex/vehiclesLogic.ts";
import { LEVEL_STYLE } from "@/lib/day.ts";

export const STATUS_STYLE: Record<Level, string> = {
  overdue: LEVEL_STYLE.bad,
  soon: LEVEL_STYLE.warn,
  ok: LEVEL_STYLE.ok,
};

export const TRAINING_STYLE: Record<TrainingState, string> = {
  approved: LEVEL_STYLE.ok,
  pending: LEVEL_STYLE.warn,
  expired: LEVEL_STYLE.bad,
};

export const TRAINING_LABEL: Record<TrainingState, string> = {
  approved: "Approved",
  pending: "Awaiting approval",
  expired: "Renewal overdue",
};

export const TRAINING_TOPICS = [
  "Defensive driving", "Wheelchair lift and tie-downs", "Resident boarding and seat belts",
  "Vehicle emergency procedures", "Pre-trip inspection",
] as const;

/** Parses an optional whole-number input. Empty is undefined; anything else that isn't a number is NaN. */
export const optionalInt = (s: string): number | undefined => (s.trim() === "" ? undefined : Number(s.replace(/,/g, "")));
