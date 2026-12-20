// Pure shift coverage rules shared by the backend, the Scheduling page and tests.
import { addDays } from "./timeClockLogic.ts";

export const COVERAGE_RULES = {
  cna: { label: "Certified nurse aide on duty", short: "certified nurse aide", rule: "R432-270-14(6)", why: "Type II communities need a CNA on duty 24 hours a day" },
  cpr: { label: "CPR and first aid trained staff on duty", short: "CPR / first aid trained staff", rule: "R432-270-26(1)", why: "Someone with current CPR and first aid must be on duty at all times" },
  secure: { label: "Staff in the memory care unit", short: "staff in the memory care unit", rule: "R432-270-15(4)", why: "At least one direct care staff member must be in the secure unit at all times" },
} as const;
export type CoverageKind = keyof typeof COVERAGE_RULES;

export type FacilityType = "type_i" | "type_ii";

export type CoverageShift = {
  date: string;        // YYYY-MM-DD the shift starts
  startTime: string;   // HH:MM
  endTime: string;     // HH:MM, earlier than start means it ends the next day
  isCna: boolean;
  hasCpr: boolean;     // current CPR / first aid on the shift date
  secureUnit: boolean;
};

export type Gap = { start: string; end: string }; // HH:MM, end "24:00" = midnight
export type DayCoverage = { date: string; gaps: Record<CoverageKind, Gap[]>; shiftCount: number };

const DAY_MIN = 1440;
const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
const toTime = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** Minute ranges a shift covers on `date`, including the tail of an overnight shift from the day before. */
function rangesOn(shift: CoverageShift, date: string): Array<[number, number]> {
  const start = toMin(shift.startTime);
  let end = toMin(shift.endTime);
  if (end <= start) end += DAY_MIN; // overnight
  if (shift.date === date) return [[start, Math.min(end, DAY_MIN)]];
  if (addDays(shift.date, 1) === date && end > DAY_MIN) return [[0, end - DAY_MIN]];
  return [];
}

/** Uncovered parts of one day for shifts that pass `qualifies`. */
export function findGaps(shifts: CoverageShift[], date: string, qualifies: (s: CoverageShift) => boolean): Gap[] {
  const ranges = shifts.filter(qualifies).flatMap((s) => rangesOn(s, date)).sort((a, b) => a[0] - b[0]);
  const gaps: Gap[] = [];
  let cursor = 0;
  for (const [s, e] of ranges) {
    if (s > cursor) gaps.push({ start: toTime(cursor), end: toTime(s) });
    cursor = Math.max(cursor, e);
  }
  if (cursor < DAY_MIN) gaps.push({ start: toTime(cursor), end: toTime(DAY_MIN) });
  return gaps;
}

/** Which rules apply to a community. Unset type is treated as Type II, the stricter license. */
export function rulesFor(facility: { facilityType?: FacilityType; hasSecureUnit?: boolean }): CoverageKind[] {
  const kinds: CoverageKind[] = ["cpr"];
  if ((facility.facilityType ?? "type_ii") === "type_ii") kinds.unshift("cna");
  if (facility.hasSecureUnit) kinds.push("secure");
  return kinds;
}

const QUALIFIES: Record<CoverageKind, (s: CoverageShift) => boolean> = {
  cna: (s) => s.isCna,
  cpr: (s) => s.hasCpr,
  secure: (s) => s.secureUnit,
};

/** Coverage gaps for each date. `shifts` should include the day before the first date for overnight shifts. */
export function weekCoverage(
  dates: string[],
  shifts: CoverageShift[],
  facility: { facilityType?: FacilityType; hasSecureUnit?: boolean },
): DayCoverage[] {
  const kinds = rulesFor(facility);
  return dates.map((date) => {
    const gaps = { cna: [], cpr: [], secure: [] } as Record<CoverageKind, Gap[]>;
    for (const k of kinds) gaps[k] = findGaps(shifts, date, QUALIFIES[k]);
    return { date, gaps, shiftCount: shifts.filter((s) => s.date === date).length };
  });
}

/** A shift counts as CNA coverage when the person is a CNA or the shift is labeled as a CNA shift. */
export const isCnaShift = (staffRole: string | undefined, shiftRole: string | undefined) =>
  staffRole === "cna" || /\bcna\b|nurse aide/i.test(shiftRole ?? "");
