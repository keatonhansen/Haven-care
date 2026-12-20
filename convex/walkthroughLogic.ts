import { v } from "convex/values";

// Building walkthroughs: the maintenance director and the executive director each walk the
// building every Monday and Friday. A Monday walk covers Mon–Thu and a Friday walk Fri–Sun,
// so a walk done a day late still counts for its period.

export const WALKERS = ["maintenance", "ed"] as const;
export type Walker = (typeof WALKERS)[number];
export const walkerValidator = v.union(v.literal("maintenance"), v.literal("ed"));
export const WALKER_LABELS: Record<Walker, string> = { maintenance: "Maintenance Director", ed: "Executive Director" };

export const resultStatusValidator = v.union(v.literal("ok"), v.literal("issue"), v.literal("na"));
export type ResultStatus = "ok" | "issue" | "na";

type Item = { key: string; label: string };
type Area = { key: string; label: string; items: Item[] };

export const WALK_AREAS: Area[] = [
  { key: "entry", label: "Entrance & lobby", items: [
    { key: "entry_doors", label: "Doors, locks and door alarms work" },
    { key: "entry_floor", label: "Floors clean, dry, no trip hazards" },
    { key: "entry_light", label: "Lighting working" },
    { key: "entry_odor", label: "No odors; looks welcoming" },
  ] },
  { key: "halls", label: "Hallways & stairs", items: [
    { key: "halls_light", label: "All lights working" },
    { key: "halls_rails", label: "Handrails secure" },
    { key: "halls_clear", label: "Exits and corridors clear" },
    { key: "halls_exit_signs", label: "Exit signs lit" },
  ] },
  { key: "common", label: "Common areas & dining", items: [
    { key: "common_furniture", label: "Furniture safe and in good repair" },
    { key: "common_clean", label: "Clean and tidy" },
    { key: "common_temp", label: "Temperature comfortable" },
  ] },
  { key: "kitchen", label: "Kitchen & laundry", items: [
    { key: "kitchen_leaks", label: "No leaks under sinks or equipment" },
    { key: "kitchen_hood", label: "Hood and filters clean" },
    { key: "laundry_lint", label: "Dryer lint traps clean" },
    { key: "laundry_chem", label: "Chemicals labeled and stored safely" },
  ] },
  { key: "resident", label: "Resident areas", items: [
    { key: "res_call", label: "Call lights / pendants tested" },
    { key: "res_bath", label: "Grab bars secure, no water damage" },
    { key: "res_meds", label: "Med room and storage locked" },
  ] },
  { key: "fire", label: "Fire & life safety", items: [
    { key: "fire_ext", label: "Extinguishers charged and in place" },
    { key: "fire_doors", label: "Fire doors close and latch" },
    { key: "fire_panel", label: "Fire panel shows no trouble" },
    { key: "fire_smoke", label: "Smoke detectors not covered or damaged" },
  ] },
  { key: "mech", label: "Mechanical", items: [
    { key: "mech_water", label: "Water heater / boiler normal" },
    { key: "mech_hvac", label: "HVAC running, filters OK" },
    { key: "mech_gen", label: "Generator ready (fuel, no alarms)" },
  ] },
  { key: "outside", label: "Exterior & grounds", items: [
    { key: "out_walks", label: "Walkways clear (snow, ice, debris)" },
    { key: "out_light", label: "Parking and exterior lights working" },
    { key: "out_gates", label: "Fences and gates secure" },
    { key: "out_trash", label: "Dumpster area clean" },
  ] },
];

export const WALK_ITEMS: (Item & { area: string })[] = WALK_AREAS.flatMap((a) => a.items.map((i) => ({ ...i, area: a.label })));
const ITEM_KEYS = new Set(WALK_ITEMS.map((i) => i.key));
export const isWalkItem = (key: string) => ITEM_KEYS.has(key);
export const itemLabel = (key: string) => WALK_ITEMS.find((i) => i.key === key);

export const MAX_NOTE = 500;
/** How far back missed walks are counted. */
export const MISSED_LOOKBACK_DAYS = 28;

const DAY_MS = 86_400_000;
const dayNum = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;
const fromNum = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday

/** The Monday or Friday whose walk covers this day. */
export function periodStart(date: string): string {
  const d = weekday(date);
  // Mon–Thu → back to Monday; Fri–Sun → back to Friday
  const back = d >= 1 && d <= 4 ? d - 1 : (d + 2) % 7;
  return fromNum(dayNum(date) - back);
}

/** "Monday" or "Friday" for a period start. */
export const periodLabel = (start: string) => (weekday(start) === 1 ? "Monday" : "Friday");

/** Every period start from `from` up to and including the one containing `to`. */
export function periodsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let p = periodStart(from);
  if (p < from) p = nextPeriod(p);
  const last = periodStart(to);
  while (p <= last) {
    out.push(p);
    p = nextPeriod(p);
  }
  return out;
}

export function nextPeriod(start: string): string {
  return fromNum(dayNum(start) + (weekday(start) === 1 ? 4 : 3));
}

export type WalkRef = { walker: Walker; walkDate: string };

export type WalkerStatus = {
  walker: Walker;
  periodStart: string;
  periodLabel: string;
  doneThisPeriod: boolean;
  lastWalkDate: string | null;
  /** Earlier periods in the lookback with no walk, newest first. */
  missed: string[];
};

/** Where each walker stands today: this period's walk done, and the recent periods they missed. */
export function walkerStatus(walker: Walker, walks: WalkRef[], today: string): WalkerStatus {
  const mine = walks.filter((w) => w.walker === walker && w.walkDate <= today);
  const covered = new Set(mine.map((w) => periodStart(w.walkDate)));
  const current = periodStart(today);
  const lookbackFrom = fromNum(dayNum(today) - MISSED_LOOKBACK_DAYS);
  // Periods before the first walk on file aren't counted, so a new community doesn't start in the red
  const first = mine.reduce<string | null>((m, w) => (m === null || w.walkDate < m ? w.walkDate : m), null);
  const from = first && first > lookbackFrom ? periodStart(first) : lookbackFrom;
  const missed = first
    ? periodsBetween(from, today).filter((p) => p !== current && !covered.has(p)).reverse()
    : [];
  const last = mine.reduce<string | null>((m, w) => (m === null || w.walkDate > m ? w.walkDate : m), null);
  return {
    walker, periodStart: current, periodLabel: periodLabel(current),
    doneThisPeriod: covered.has(current), lastWalkDate: last, missed,
  };
}

export type ResultInput = { key: string; status: ResultStatus; note?: string };

/** Problems with a walk before it's saved, or null when it's fine. */
export function checkResults(results: ResultInput[]): string | null {
  if (results.length === 0) return "Mark at least one item";
  const seen = new Set<string>();
  for (const r of results) {
    if (!isWalkItem(r.key)) return "Unknown checklist item";
    if (seen.has(r.key)) return "An item was marked twice";
    seen.add(r.key);
    if (r.status === "issue" && !r.note?.trim()) return `Describe the problem: ${itemLabel(r.key)?.label}`;
  }
  return null;
}
