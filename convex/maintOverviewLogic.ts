// Maintenance overview and survey map (milestone-115). Pure rules shared by the page and tests.
// Each R432-270-25 requirement gets a green, amber or red status from the logs that document it.
import { DRILL_SHIFTS, WATER_MAX_F, WATER_MIN_F, missingShifts, previousQuarter, quarterOf } from "./buildingLogic.ts";
import { licenseStatus } from "./pestControlLogic.ts";
import { taskStatus } from "./pmScheduleLogic.ts";
import type { PmGroup, PmSource, PmStatus } from "./pmScheduleLogic.ts";
import { inspectionStatus, serviceStatus, trainingState } from "./vehiclesLogic.ts";
import type { ServiceDue } from "./vehiclesLogic.ts";

export type Level = "red" | "amber" | "green";
const RANK: Record<Level, number> = { red: 2, amber: 1, green: 0 };
export const worstLevel = (levels: Level[]): Level => levels.reduce<Level>((w, l) => (RANK[l] > RANK[w] ? l : w), "green");

/** A PM task with its last-done date already converted to the viewer's calendar day. */
export type PmInput = { key: string; name: string; group: PmGroup; days: number; months: number[] | null; source: PmSource | null; lastDay: string | null };
export type WaterInput = { readingAt: string; area: string; tempF: number; inRange: boolean };
export type DrillInput = { drillType: string; drillDate: string; shift: string };
export type ProviderInput = { name: string; company?: string; licenseExpires: string };
export type VehicleInput = { name: string; lastInspection: { date: string; passed: boolean } | null; nextDue: ServiceDue | null; currentMiles: number | null };
export type TrainingInput = { staffId: string; staffName: string; date: string; approvedAt?: string; expires?: string };

export type SurveyInput = {
  today: string;
  nowMs: number;
  tasks: PmInput[];
  water: WaterInput[];
  drills: DrillInput[];
  providers: ProviderInput[];
  vehicles: VehicleInput[];
  trainings: TrainingInput[];
};

export type Requirement = { key: string; rule: string; title: string; level: Level; detail: string; problems: string[]; link: string };

const DAY_MS = 86_400_000;
export const WATER_CHECK_DAYS = 7;
export const WATER_LOOKBACK_DAYS = 30;
const MAX_PROBLEMS = 6;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export type TaskWithStatus = PmInput & { status: PmStatus };
export const withTaskStatus = (tasks: PmInput[], today: string): TaskWithStatus[] =>
  tasks.map((t) => ({ ...t, status: taskStatus({ months: t.months ?? undefined }, t.days, t.lastDay, today) }));

/** Red when any task is overdue, amber when any is due soon or never logged. */
export function pmLevel(tasks: TaskWithStatus[]): { level: Level; detail: string; problems: string[] } {
  const overdue = tasks.filter((t) => t.status.level === "overdue");
  const never = tasks.filter((t) => t.status.level === "never");
  const soon = tasks.filter((t) => t.status.level === "soon");
  const level: Level = overdue.length ? "red" : never.length || soon.length ? "amber" : "green";
  const parts = [
    overdue.length && `${overdue.length} overdue`,
    soon.length && `${soon.length} due soon`,
    never.length && `${never.length} not logged yet`,
  ].filter(Boolean);
  return {
    level,
    detail: parts.length ? parts.join(", ") : `All ${plural(tasks.length, "task")} current`,
    problems: [...overdue, ...soon, ...never].slice(0, MAX_PROBLEMS).map((t) => t.name),
  };
}

/** Red with no check in 7 days; amber when a reading in the last 30 days was out of range. */
export function waterLevel(readings: WaterInput[], nowMs: number): { level: Level; detail: string; problems: string[] } {
  const recent = readings.filter((r) => nowMs - Date.parse(r.readingAt) <= WATER_CHECK_DAYS * DAY_MS);
  const outside = readings.filter((r) => !r.inRange && nowMs - Date.parse(r.readingAt) <= WATER_LOOKBACK_DAYS * DAY_MS);
  const problems = outside.slice(0, MAX_PROBLEMS).map((r) => `${r.area}: ${r.tempF} °F`);
  if (recent.length === 0) return { level: "red", detail: `No hot water check in the last ${WATER_CHECK_DAYS} days`, problems };
  if (outside.length) return { level: "amber", detail: `${plural(outside.length, "reading")} outside ${WATER_MIN_F}–${WATER_MAX_F} °F in ${WATER_LOOKBACK_DAYS} days`, problems };
  return { level: "green", detail: `Checked this week, all ${WATER_MIN_F}–${WATER_MAX_F} °F`, problems };
}

/** Red when last quarter is missing a shift's fire drill. This quarter's remaining shifts are noted, not flagged. */
export function drillLevel(drills: DrillInput[], today: string): { level: Level; detail: string; problems: string[] } {
  const prev = previousQuarter(today);
  const missedLast = missingShifts(drills, prev.year, prev.quarter);
  const remaining = missingShifts(drills, Number(today.slice(0, 4)), quarterOf(today));
  if (missedLast.length) {
    return { level: "red", detail: `Q${prev.quarter} ${prev.year} missed: ${missedLast.join(", ")} shift`, problems: missedLast.map((s) => `${s} shift, Q${prev.quarter}`) };
  }
  const detail = remaining.length === 0
    ? `Every shift drilled this quarter`
    : remaining.length === DRILL_SHIFTS.length
      ? `Last quarter complete. This quarter still needs all ${DRILL_SHIFTS.length} shifts`
      : `Last quarter complete. Still needed this quarter: ${remaining.join(", ")}`;
  return { level: "green", detail, problems: [] };
}

export function pestLevel(providers: ProviderInput[], today: string): { level: Level; detail: string; problems: string[] } {
  const statuses = providers.map((p) => ({ name: p.company ?? p.name, s: licenseStatus(p.licenseExpires, today) }));
  const current = statuses.filter((x) => x.s.level !== "expired");
  const flagged = statuses.filter((x) => x.s.level !== "ok");
  const problems = flagged.map((x) => `${x.name}: ${x.s.level === "expired" ? "license expired" : `expires in ${plural(x.s.daysLeft, "day")}`}`);
  if (providers.length === 0) return { level: "red", detail: "No licensed provider on file", problems };
  if (current.length === 0) return { level: "red", detail: "No provider has a current license", problems };
  if (flagged.length) return { level: "amber", detail: `${plural(flagged.length, "license")} expiring or expired`, problems };
  return { level: "green", detail: `${plural(current.length, "licensed provider")} on file`, problems };
}

/** Vehicles inspected weekly and serviced on time; each driver's latest training approved and current. */
export function transportLevel(vehicles: VehicleInput[], trainings: TrainingInput[], today: string): { level: Level; detail: string; problems: string[] } {
  const problems: string[] = [];
  const levels: Level[] = [];
  for (const v of vehicles) {
    const insp = inspectionStatus(v.lastInspection?.date ?? null, today);
    const failed = v.lastInspection && !v.lastInspection.passed;
    const svc = serviceStatus(v.nextDue, v.currentMiles, today);
    if (insp.level === "overdue" || failed) { levels.push("red"); problems.push(`${v.name}: ${failed ? "failed last inspection" : insp.text}`); }
    else if (insp.level === "soon") { levels.push("amber"); problems.push(`${v.name}: ${insp.text}`); }
    if (svc?.level === "overdue") { levels.push("red"); problems.push(`${v.name}: ${svc.text}`); }
    else if (svc?.level === "soon") { levels.push("amber"); problems.push(`${v.name}: ${svc.text}`); }
  }
  // Only each driver's newest training counts, so a renewal clears an old expired one
  const latest = new Map<string, TrainingInput>();
  for (const t of trainings) {
    const prev = latest.get(t.staffId);
    if (!prev || t.date > prev.date) latest.set(t.staffId, t);
  }
  for (const t of latest.values()) {
    const state = trainingState(t, today);
    if (state !== "approved") { levels.push("amber"); problems.push(`${t.staffName}: training ${state === "expired" ? "expired" : "awaiting approval"}`); }
  }
  const level = worstLevel(levels);
  const detail = vehicles.length === 0 && latest.size === 0
    ? "No vehicles or driver training on file"
    : level === "green" ? `${plural(vehicles.length, "vehicle")} inspected, ${plural(latest.size, "driver")} trained` : `${plural(problems.length, "item")} need attention`;
  return { level, detail, problems: problems.slice(0, MAX_PROBLEMS) };
}

type PmRequirement = { key: string; rule: string; title: string; groups: PmGroup[]; link: string };
const PM_REQUIREMENTS: PmRequirement[] = [
  { key: "repair", rule: "R432-270-25(1)", title: "Written PM schedule; building, fixtures and grounds in good repair", groups: ["bldg", "bext", "hkg", "safe", "adm", "mc", "cus"], link: "/maintenance-schedule" },
  { key: "fire", rule: "R432-270-25(2)(a)", title: "Fire rated construction and fire protection systems", groups: ["fire"], link: "/maintenance-schedule" },
  { key: "ext", rule: "R432-270-25(2)(b)", title: "Entrances, exits, steps and walkways clear of ice, snow and hazards", groups: ["ext"], link: "/maintenance-schedule" },
  { key: "elec", rule: "R432-270-25(2)(c)", title: "Electrical systems, appliances, cords and call system", groups: ["elec"], link: "/maintenance-schedule" },
  { key: "hvac", rule: "R432-270-25(2)(d)", title: "Heating, cooling and ventilation filters per manufacturer", groups: ["hvac"], link: "/maintenance-schedule" },
];

/** The survey-ready map, in rule order. */
export function surveyMap(input: SurveyInput): Requirement[] {
  const tasks = withTaskStatus(input.tasks, input.today);
  const inGroups = (groups: PmGroup[]) => tasks.filter((t) => groups.includes(t.group));
  const merge = (...parts: { level: Level; detail: string; problems: string[] }[]) => ({
    level: worstLevel(parts.map((p) => p.level)),
    detail: parts.map((p) => p.detail).join(". "),
    problems: parts.flatMap((p) => p.problems).slice(0, MAX_PROBLEMS),
  });

  const rows: Requirement[] = PM_REQUIREMENTS.map((r) => ({ ...r, ...pmLevel(inGroups(r.groups)) }));
  rows.push({
    key: "pest", rule: "R432-270-25(3)", title: "Pest control by a licensed contractor or certified employee", link: "/pest-control",
    ...merge(pestLevel(input.providers, input.today), pmLevel(inGroups(["pest"]))),
  });
  // Linked hot water task is already covered by the readings themselves
  rows.push({
    key: "water", rule: "R432-270-25(5)", title: `Hot water kept ${WATER_MIN_F}–${WATER_MAX_F} °F in resident and public areas`, link: "/building-safety?tab=water",
    ...merge(waterLevel(input.water, input.nowMs), pmLevel(inGroups(["water"]).filter((t) => t.source !== "water"))),
  });
  rows.push({
    key: "drills", rule: "R432-270-25", title: "Fire drills on every shift each quarter, and disaster drills", link: "/building-safety?tab=drills",
    ...merge(drillLevel(input.drills, input.today), pmLevel(inGroups(["emer"]))),
  });
  rows.push({ key: "laundry", rule: "R432-270-24", title: "Laundry equipment available and in good working order", link: "/maintenance-schedule", ...pmLevel(inGroups(["laun"])) });
  rows.push({ key: "transport", rule: "Community policy", title: "Resident transport vehicles inspected and drivers trained", link: "/vehicles", ...transportLevel(input.vehicles, input.trainings, input.today) });
  return rows;
}

// ─── Records list ────────────────────────────────────────────────────────────

export const RECORD_KINDS = ["work_order", "pm", "water", "pest", "drill", "vehicle", "vendor", "expense"] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];
export const RECORD_LABEL: Record<RecordKind, string> = {
  work_order: "Work orders", pm: "PM tasks", water: "Hot water", pest: "Pest control",
  drill: "Drills", vehicle: "Vehicles", vendor: "Vendor reviews", expense: "Expenses",
};

export const MAX_RANGE_DAYS = 366;
/** Rows read per record type; the list says when a type was cut off. */
export const PER_KIND_LIMIT = 300;

const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

export function validateRange(from: string, to: string): string | null {
  if (!isDay(from) || !isDay(to)) return "Pick a start and end date";
  if (from > to) return "The start date must be before the end date";
  if ((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS > MAX_RANGE_DAYS) return "Pick a range of a year or less";
  return null;
}

/** "$1,234.50" from whole cents. */
export const money = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
