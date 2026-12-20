import { addDays } from "./timeClockLogic.ts";

export const WATER_MIN_F = 105;
export const WATER_MAX_F = 120;
export const WATER_RULE = "R432-270-24(5)";
export const DRILL_RULE = "R432-270-25";
// Utah says "regular" without a number; these are the community's own schedule.
export const WATER_POLICY_DAYS = 7;
export const INSPECTION_POLICY_DAYS = 30;

export const waterInRange = (tempF: number) => tempF >= WATER_MIN_F && tempF <= WATER_MAX_F;

export const SAFETY_ITEMS = [
  { key: "exits", label: "Exits and hallways clear, exit doors open from inside" },
  { key: "extinguishers", label: "Fire extinguishers charged and tagged" },
  { key: "alarms", label: "Smoke detectors and fire alarm panel normal" },
  { key: "emergency_lights", label: "Emergency and exit lights working" },
  { key: "call_system", label: "Resident call system working" },
  { key: "floors", label: "Floors dry, no trip hazards or loose rugs" },
  { key: "handrails", label: "Handrails and grab bars secure" },
  { key: "chemicals", label: "Chemicals, sharps and medications locked up" },
  { key: "equipment", label: "Lifts, wheelchairs and beds in good repair" },
  { key: "outdoor", label: "Walkways, parking and outdoor lighting safe" },
  { key: "secure_doors", label: "Memory care doors and alarms working" },
] as const;
export type SafetyKey = (typeof SAFETY_ITEMS)[number]["key"];

export const DRILL_SHIFTS = ["day", "evening", "night"] as const;
export type DrillShift = (typeof DRILL_SHIFTS)[number];

export const EVAC_ABILITIES = [
  { key: "independent", label: "On their own" },
  { key: "assisted", label: "Needed help" },
  { key: "unable", label: "Could not evacuate" },
] as const;
export type EvacAbility = (typeof EVAC_ABILITIES)[number]["key"];

export const quarterOf = (date: string) => Math.ceil(Number(date.slice(5, 7)) / 3);

type DrillLike = { drillType: string; drillDate: string; shift: string };

/** Which shifts had a fire drill in the given year and quarter. */
export function drilledShifts(drills: DrillLike[], year: number, quarter: number): Set<string> {
  return new Set(
    drills
      .filter((d) => d.drillType === "fire" && Number(d.drillDate.slice(0, 4)) === year && quarterOf(d.drillDate) === quarter)
      .map((d) => d.shift),
  );
}

/** The quarter before the one containing `today`. */
export function previousQuarter(today: string): { year: number; quarter: number } {
  const year = Number(today.slice(0, 4));
  const q = quarterOf(today);
  return q === 1 ? { year: year - 1, quarter: 4 } : { year, quarter: q - 1 };
}

export function missingShifts(drills: DrillLike[], year: number, quarter: number): DrillShift[] {
  const done = drilledShifts(drills, year, quarter);
  return DRILL_SHIFTS.filter((s) => !done.has(s));
}

/** True when the latest date is missing or older than `days` before today. */
export function isLate(latest: string | null, today: string, days: number): boolean {
  return !latest || latest.slice(0, 10) < addDays(today, -days);
}
