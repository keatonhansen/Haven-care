// The written preventive maintenance schedule (R432-270-25(1)) and its due-date rules.
// Utah requires a written schedule but sets no intervals except the hot water range,
// so these intervals are suggested starting points each community can change.

export const PM_GROUPS = [
  { key: "fire", label: "Fire and life safety", rule: "R432-270-25(2)(a): fire rated construction and assemblies, per R710-3" },
  { key: "emer", label: "Emergency safety", rule: "Job duty: train staff, and perform and document fire and disaster drills" },
  { key: "elec", label: "Electrical and call system", rule: "R432-270-25(2)(c): electrical systems, appliances, cords, call lights, switches" },
  { key: "hvac", label: "Heating, cooling, and ventilation", rule: "R432-270-25(2)(d): filters inspected, cleaned, or replaced per manufacturer specifications" },
  { key: "water", label: "Hot water and plumbing", rule: "R432-270-25(5): automatic temperature controls; 105 to 120 °F in public and resident care areas" },
  { key: "ext", label: "Entrances and grounds", rule: "R432-270-25(2)(b): entrances, exits, steps, walkways free of ice, snow, and hazards" },
  { key: "bext", label: "Building exterior and grounds", rule: "Job duty: grounds, landscaping, sprinklers, lighting, gutters, roof, windows, electrical boxes" },
  { key: "pest", label: "Pest control", rule: "R432-270-25(3): program run by a licensed contractor or certified employee" },
  { key: "bldg", label: "Building, fixtures, and equipment", rule: "R432-270-25(1): equipment, buildings, fixtures, spaces, and grounds safe, clean, operable, in good repair" },
  { key: "laun", label: "Laundry", rule: "R432-270-24: resident washer and dryer available; no food in laundry areas. R432-6-106: equipment in good working order" },
  { key: "hkg", label: "Housekeeping and laundry oversight", rule: "Job duty: random quality inspections, supplies, staff training" },
  { key: "safe", label: "Safety postings", rule: "Job duty: safety data sheets, eye flush stations, other required postings" },
  { key: "adm", label: "Administration", rule: "Job duty: budget and management communication" },
  { key: "mc", label: "Memory care and resident safety", rule: "Suggested practice" },
  { key: "cus", label: "Your own tasks", rule: "Added by your community" },
] as const;
export type PmGroup = (typeof PM_GROUPS)[number]["key"];
export const PM_GROUP_KEYS = PM_GROUPS.map((g) => g.key) as PmGroup[];

/** Tasks whose completion comes from another log instead of being checked off here. */
export type PmSource = "water" | "fire_drill" | "disaster_drill" | "pest";

export type PmTask = {
  key: string;
  name: string;
  group: PmGroup;
  days: number;
  /** Months (1-12) the task is in season. Out of season it is never due. */
  months?: number[];
  source?: PmSource;
  custom?: boolean;
};

type Row = [key: string, name: string, days: number, source?: PmSource, months?: number[]];
const rows = (group: PmGroup, list: Row[]): PmTask[] =>
  list.map(([key, name, days, source, months]) => ({ key, name, group, days, ...(source ? { source } : {}), ...(months ? { months } : {}) }));

export const PM_TASKS: PmTask[] = [
  ...rows("fire", [
    ["fdoor", "Fire and smoke doors close and latch fully, nothing propping them open", 30],
    ["fwall", "Fire and smoke barriers, penetrations, and firestopping look intact", 90],
    ["fext", "Fire extinguishers charged, mounted, and tagged", 30],
    ["fpanel", "Fire alarm panel shows no trouble or supervisory signals", 30],
    ["elight", "Emergency lighting and exit signs test", 30],
    ["gchk", "Generator visual check: fuel, oil, coolant, battery", 7],
    ["gen", "Generator weekly test run: inspect and document", 7],
    ["fasvc", "Fire alarm inspection by licensed contractor", 365],
    ["spsvc", "Sprinkler inspection by licensed contractor", 90],
    ["exsvc", "Extinguisher annual service by licensed contractor", 365],
    ["hood", "Kitchen hood and suppression system service", 180],
    ["fmon", "Fire alarm monitoring system test", 90],
    ["shead", "Sprinkler heads clear, undamaged, and not blocked", 90],
    ["gensvc", "Generator maintenance company service", 180],
  ]),
  ...rows("elec", [
    ["call", "Resident call lights tested in every room and bathroom", 30],
    ["gfci", "GFCI outlets tested in bathrooms, kitchens, and laundry", 30],
    ["cord", "Cords, power strips, and appliances inspected", 90],
    ["epanel", "Electrical panels clear, closed, and labeled", 90],
    ["sw", "Switches, outlets, and cover plates walkthrough", 90],
  ]),
  ...rows("hvac", [
    ["filt", "Air filters inspected, cleaned, or replaced (per manufacturer)", 90],
    ["hvsvc", "HVAC professional service", 180],
    ["exfan", "Bathroom, kitchen, and laundry exhaust fans cleaned", 180],
    ["cond", "Condensate drains and pans checked", 90],
    ["htemp", "Building temperatures comfortable and in range", 7],
  ]),
  ...rows("water", [
    ["wtemp", "Hot water temperature readings", 7, "water"],
    ["mixv", "Hot water temperature controls and mixing valves checked", 90],
    ["wheat", "Water heater and boiler inspection", 180],
    ["plumb", "Plumbing walkthrough: leaks, toilets, faucets, drains", 30],
    ["bflow", "Backflow preventer test by certified tester", 365],
    ["wmp", "Water management plan review", 365],
    ["soft", "Water softener working and salt level checked", 30],
  ]),
  ...rows("ext", [
    ["snow", "Entrances, steps, and walkways clear of ice and snow (November to March)", 1, undefined, [11, 12, 1, 2, 3]],
    ["edoor", "Entrances and exits open freely and are unobstructed", 7],
    ["walk", "Walkways, steps, curbs, and railings: hazards and trip points", 30],
    ["plight", "Exterior and parking lot lighting", 30],
    ["roof", "Roof, gutters, and drainage", 180],
  ]),
  ...rows("pest", [
    ["pest", "Pest control service by licensed provider", 30, "pest"],
    ["pins", "Interior walkthrough for signs of pests: kitchen, trash, storage", 30],
  ]),
  ...rows("bldg", [
    ["comm", "Common areas walkthrough: floors, furniture, lighting", 7],
    ["hand", "Handrails and grab bars secure", 30],
    ["unit", "Resident unit preventive check (each unit)", 180],
    ["kequip", "Kitchen and laundry equipment service", 90],
    ["elev", "Elevator service by contractor", 30],
    ["eleca", "Elevator inspection certificate current", 365],
    ["eroom", "Elevator room clean, clear, and secure", 30],
    ["iarea1", "Staff hallways, gathering rooms, and dining rooms: clean, orderly, safe", 30],
    ["iarea2", "Storage rooms, offices, and mechanical closets: orderly and safe", 30],
    ["iarea3", "Kitchen, walk-in freezer, and refrigerators: working, clean, in good repair", 30],
    ["floor", "Floors waxed and buffed where needed", 90],
  ]),
  ...rows("laun", [
    ["lwash", "Resident washer and dryer working and available for residents", 7],
    ["lnofood", "No food stored, prepared, or served in any laundry area", 7],
    ["dryer", "Dryer vents and lint traps cleaned", 90],
    ["lequip", "Laundry equipment service, including ironing equipment", 90],
  ]),
  ...rows("mc", [
    ["mcdoor", "Memory care exit and door alarm test", 7],
    ["mcsafe", "Memory care hazards: chemicals locked, outlets covered, courtyard secure", 7],
    ["wscr", "Window stops, locks, and screens", 90],
  ]),
  ...rows("emer", [
    ["fdrill", "Fire drill (confirm timing with R710-4 and your fire marshal)", 90, "fire_drill"],
    ["ddrill", "Disaster drill", 180, "disaster_drill"],
    ["etrain", "Staff trained on fire and other emergency response", 180],
  ]),
  ...rows("bext", [
    ["gwalk", "Daily grounds walk: clean, orderly, and safe for residents, visitors, and staff", 1],
    ["wash", "Sidewalks and patios blown or power washed", 7],
    ["sprk", "Sprinkler system working and adjusted for the season", 30],
    ["sprkw", "Sprinkler winterization", 365, undefined, [10, 11]],
    ["sprks", "Sprinkler spring start-up", 365, undefined, [3, 4]],
    ["trim", "Trees, bushes, and landscaping trimmed and groomed", 30],
    ["ltimer", "Exterior lights work and timers turn them on and off at the right times", 7],
    ["gutter", "Gutters clean, undamaged, and draining; downspouts disperse water", 90],
    ["extwash", "Building exterior cleaned or power washed", 180],
    ["win", "Windows clean and in good working order", 90],
    ["ebox", "Electrical boxes secure", 90],
  ]),
  ...rows("hkg", [
    ["hkins", "Random cleaning quality inspection (note the rooms checked)", 7],
    ["lins", "Random laundry quality inspection", 14],
    ["hksup", "Housekeeping supplies ordered within budget", 30],
    ["hktr", "Housekeeping staff training", 90],
  ]),
  ...rows("safe", [
    ["sds", "Safety data sheets binder complete and current", 180],
    ["eyew", "Eye flush stations tested and clear", 7],
    ["spost", "Safety postings and evacuation maps posted and current", 90],
  ]),
  ...rows("adm", [
    ["spdn", "Spenddown form updated with expenses", 1],
    ["bmgmt", "Management informed of major repairs or equipment needs", 30],
  ]),
];

export const BUILT_IN_KEYS = new Set(PM_TASKS.map((t) => t.key));
export const MAX_CUSTOM_TASKS = 100;
export const MAX_TASK_NAME = 160;
export const MAX_INTERVAL_DAYS = 3650;
export const MAX_NOTE = 500;

export type PmLevel = "overdue" | "never" | "soon" | "ok" | "seasonal";
export type PmStatus = { level: PmLevel; daysLeft: number | null; nextDue: string | null };

const DAY_MS = 86_400_000;
const dayNum = (date: string) => Math.floor(Date.parse(`${date}T00:00:00Z`) / DAY_MS);
export const addDays = (date: string, days: number) => new Date((dayNum(date) + days) * DAY_MS).toISOString().slice(0, 10);

/** How many days before the due date a task counts as "due soon". */
// Capped below the interval so a daily task logged today isn't immediately "due soon"
export const soonWindow = (days: number) => Math.min(days - 1, Math.max(2, Math.round(days * 0.1)));

/**
 * Status of one task on `today` (YYYY-MM-DD, the user's calendar day).
 * Out-of-season tasks are never due; tasks never logged count as needing attention.
 */
export function taskStatus(task: Pick<PmTask, "months">, days: number, lastDone: string | null, today: string): PmStatus {
  const month = Number(today.slice(5, 7));
  if (task.months && !task.months.includes(month)) return { level: "seasonal", daysLeft: null, nextDue: null };
  if (!lastDone) return { level: "never", daysLeft: null, nextDue: null };
  const daysLeft = days - (dayNum(today) - dayNum(lastDone));
  const nextDue = addDays(lastDone, days);
  if (daysLeft < 0) return { level: "overdue", daysLeft, nextDue };
  if (daysLeft <= soonWindow(days)) return { level: "soon", daysLeft, nextDue };
  return { level: "ok", daysLeft, nextDue };
}

export const needsAttention = (level: PmLevel) => level === "overdue" || level === "never" || level === "soon";

/** Short text for a status, e.g. "Overdue by 3 days". */
export function statusText(s: PmStatus): string {
  const plural = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
  switch (s.level) {
    case "seasonal": return "Out of season, not due now";
    case "never": return "Not logged yet";
    case "overdue": return `Overdue by ${plural(-(s.daysLeft ?? 0))}`;
    case "soon": return s.daysLeft === 0 ? "Due today" : `Due in ${plural(s.daysLeft ?? 0)}`;
    case "ok": return `Next due in ${plural(s.daysLeft ?? 0)}`;
  }
}

/** Validates a custom task's fields. Returns an error message or null. */
export function validateCustomTask(name: string, group: string, days: number): string | null {
  if (!name.trim()) return "Name the task";
  if (name.trim().length > MAX_TASK_NAME) return `Keep the name under ${MAX_TASK_NAME} characters`;
  if (!(PM_GROUP_KEYS as string[]).includes(group)) return "Pick a group";
  return validateInterval(days);
}

export function validateInterval(days: number): string | null {
  if (!Number.isInteger(days) || days < 1 || days > MAX_INTERVAL_DAYS) return `Enter a whole number of days from 1 to ${MAX_INTERVAL_DAYS}`;
  return null;
}
