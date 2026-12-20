// Pure rules for the recurring Utah compliance checklist, shared by backend, UI and tests.
import { addDays, endOfMonth, format, getISOWeek, getISOWeekYear, parseISO, startOfISOWeek } from "date-fns";

export const CADENCES = ["daily", "weekly", "monthly", "quarterly", "semiannual", "annual"] as const;
export type Cadence = (typeof CADENCES)[number];

export const CADENCE_LABELS: Record<Cadence, string> = {
  daily: "Daily",
  weekly: "Weekly",
  monthly: "Monthly",
  quarterly: "Quarterly",
  semiannual: "Every 6 months",
  annual: "Yearly",
};

/** Existing logs elsewhere in the app that already prove a checklist item. */
export const LINK_KEYS = ["fridge", "controlled", "water", "fire_drill", "disaster_drill", "qa_meeting"] as const;
export type LinkKey = (typeof LINK_KEYS)[number];

export const LINK_TARGETS: Record<LinkKey, { label: string; href: string }> = {
  fridge: { label: "Fridge log", href: "/med-safety?tab=fridge" },
  controlled: { label: "Controlled counts", href: "/med-safety?tab=controlled" },
  water: { label: "Hot water log", href: "/building-safety?tab=water" },
  fire_drill: { label: "Fire drills", href: "/building-safety?tab=drills" },
  disaster_drill: { label: "Disaster drills", href: "/building-safety?tab=drills" },
  qa_meeting: { label: "QA committee", href: "/quality-assurance?tab=committee" },
};

export type Period = { key: string; label: string; start: string; end: string };

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => format(d, "yyyy-MM-dd");

/**
 * The period a calendar day (YYYY-MM-DD, community-local) falls in. Keys are zero-padded so they
 * sort chronologically within a cadence. `end` is the due date.
 */
export function periodFor(cadence: Cadence, day: string): Period {
  const d = parseISO(day);
  const y = d.getFullYear();
  const m = d.getMonth(); // 0-based
  switch (cadence) {
    case "daily":
      return { key: `D-${day}`, label: format(d, "EEE, MMM d"), start: day, end: day };
    case "weekly": {
      const start = startOfISOWeek(d);
      return {
        key: `W-${getISOWeekYear(d)}-${pad(getISOWeek(d))}`,
        label: `Week of ${format(start, "MMM d")}`,
        start: ymd(start),
        end: ymd(addDays(start, 6)),
      };
    }
    case "monthly":
      return { key: `M-${y}-${pad(m + 1)}`, label: format(d, "MMMM yyyy"), start: `${y}-${pad(m + 1)}-01`, end: ymd(endOfMonth(d)) };
    case "quarterly": {
      const q = Math.floor(m / 3) + 1;
      const first = (q - 1) * 3;
      return {
        key: `Q-${y}-${q}`,
        label: `Q${q} ${y}`,
        start: `${y}-${pad(first + 1)}-01`,
        end: ymd(endOfMonth(new Date(y, first + 2, 1))),
      };
    }
    case "semiannual": {
      const h = m < 6 ? 1 : 2;
      return {
        key: `H-${y}-${h}`,
        label: h === 1 ? `Jan–Jun ${y}` : `Jul–Dec ${y}`,
        start: h === 1 ? `${y}-01-01` : `${y}-07-01`,
        end: h === 1 ? `${y}-06-30` : `${y}-12-31`,
      };
    }
    case "annual":
      return { key: `Y-${y}`, label: String(y), start: `${y}-01-01`, end: `${y}-12-31` };
  }
}

/** The period just before the one containing `day`. */
export function previousPeriod(cadence: Cadence, day: string): Period {
  const current = periodFor(cadence, day);
  return periodFor(cadence, ymd(addDays(parseISO(current.start), -1)));
}

/** The last `count` periods, newest first, ending with the one containing `day`. */
export function recentPeriods(cadence: Cadence, day: string, count: number): Period[] {
  const out: Period[] = [periodFor(cadence, day)];
  while (out.length < count) out.push(previousPeriod(cadence, out[out.length - 1].start));
  return out;
}

export type LogStatus = "complete" | "exception";
export type ItemStatus = LogStatus | "open" | "due_today" | "overdue";

/** Status of one item's period as of `today`. Overdue only once the due date has passed. */
export function itemStatus(period: Period, today: string, logged: LogStatus | null): ItemStatus {
  if (logged) return logged;
  if (today > period.end) return "overdue";
  return today === period.end ? "due_today" : "open";
}

/** Returns an error message, or null when the sign-off is valid. */
export function validateSignOff(status: LogStatus, notes: string | undefined): string | null {
  if (status === "exception" && !notes?.trim()) return "Describe what went wrong and what was done about it";
  if ((notes?.length ?? 0) > 2000) return "Keep notes under 2,000 characters";
  return null;
}

/** Returns an error message, or null when an item definition is valid. */
export function validateItem(item: { title: string; ruleRef: string; category: string; ownerRole: string }): string | null {
  if (!item.title.trim()) return "Add a title";
  if (item.title.length > 200) return "Keep the title under 200 characters";
  if (!item.category.trim()) return "Choose a category";
  if (!item.ownerRole.trim()) return "Choose who is responsible";
  if (item.ruleRef.length > 60) return "Keep the rule number short";
  return null;
}

/** Fire drills must cover the day, evening and night shift each quarter. A whole-building drill counts for all three. */
export function fireDrillShiftsMissing(shifts: Array<"day" | "evening" | "night" | "all">): Array<"day" | "evening" | "night"> {
  if (shifts.includes("all")) return [];
  return (["day", "evening", "night"] as const).filter((s) => !shifts.includes(s));
}

type DefaultItem = {
  title: string; ruleRef: string; category: string; cadence: Cadence; detail: string; ownerRole: string; linkKey?: LinkKey;
};

/** Starter checklist, from the community's CareSync Utah setup (Utah R432-270). */
export const DEFAULT_ITEMS: DefaultItem[] = [
  { title: "Medication records signed for every dose", ruleRef: "R432-270-18(11)", category: "Medication", cadence: "daily", detail: "Each scheduled and PRN dose shows the medication, dose, route, time and the signature of the person who administered it.", ownerRole: "Med tech" },
  { title: "Controlled substances counted and secured", ruleRef: "R432-270-18(19)(b)", category: "Medication", cadence: "daily", detail: "Counts reconciled each shift; controlled substances locked and access limited to authorized staff.", ownerRole: "Med tech", linkKey: "controlled" },
  { title: "Refrigerated medications stored at 36–46 °F", ruleRef: "R432-270-18(18)", category: "Medication", cadence: "daily", detail: "Refrigerated medications kept separate from food; temperature logged.", ownerRole: "Med tech", linkKey: "fridge" },
  { title: "Meal temperatures and intake documented", ruleRef: "R432-270-21(1)(c)(ii)", category: "Food service", cadence: "daily", detail: "Food served at the proper temperature; intake recorded for residents on monitoring.", ownerRole: "Dietary" },
  { title: "ID badges worn by direct-care staff", ruleRef: "R432-1-4", category: "Staff & training", cadence: "daily", detail: "Name and title visible on every direct-care employee and volunteer.", ownerRole: "Administrator" },
  { title: "Bath and shower water temperatures checked", ruleRef: "R432-270-8(10)(b)(ii)", category: "Environment", cadence: "weekly", detail: "Safe water temperature logged at each fixture to prevent scalding.", ownerRole: "Maintenance", linkKey: "water" },
  { title: "Three meals plus snacks served, menus posted", ruleRef: "R432-270-21(1)(b),(d)", category: "Food service", cadence: "weekly", detail: "Three meals a day, seven days a week, plus snacks. No more than 14 hours between the evening meal and breakfast unless an evening snack is available.", ownerRole: "Dietary" },
  { title: "PRN effectiveness documented", ruleRef: "R432-270-18(11)", category: "Medication", cadence: "weekly", detail: "Each PRN dose records why it was given and whether it worked.", ownerRole: "Med tech" },
  { title: "Incident and medication error follow-ups reviewed", ruleRef: "R432-270-18(14)–(15)", category: "Records & QA", cadence: "weekly", detail: "Every medication error has an incident report and a documented notification to the licensed professional.", ownerRole: "Administrator" },
  { title: "In-service training logged for every employee", ruleRef: "R432-270-8(10)(a)–(b)", category: "Staff & training", cadence: "monthly", detail: "Documented in-service on abuse reporting, accident prevention, dementia care, first aid, medication assistance and resident rights.", ownerRole: "Administrator" },
  { title: "Fire extinguishers, smoke alarms and exit lights checked", ruleRef: "R432-270-25", category: "Emergency & safety", cadence: "monthly", detail: "All devices in place, charged and unobstructed; exit lights lit.", ownerRole: "Maintenance" },
  { title: "Emergency food and water supply verified", ruleRef: "R432-270-21(1)(a)", category: "Food service", cadence: "monthly", detail: "One-week supply of nonperishable and three-day supply of perishable food on hand to prepare planned menus.", ownerRole: "Dietary" },
  { title: "Preventive maintenance walkthrough completed", ruleRef: "R432-270-24", category: "Environment", cadence: "monthly", detail: "Maintenance completed on the written preventive schedule and documented.", ownerRole: "Maintenance" },
  { title: "Resident record audit", ruleRef: "R432-270-20(3)", category: "Records & QA", cadence: "monthly", detail: "Each resident file has the signed health assessment, level of care assessment, medication record, signed agreement and service plan.", ownerRole: "Administrator" },
  { title: "Quality assurance follow-ups tracked", ruleRef: "R432-270-5(2)", category: "Records & QA", cadence: "monthly", detail: "Open quality issues have an owner and a due date until resolved.", ownerRole: "Administrator" },
  { title: "Fire drill held on every shift", ruleRef: "R432-270-25(8)(b)(iii)", category: "Emergency & safety", cadence: "quarterly", detail: "Quarterly fire drill on each shift. Document date, participants, problems encountered and each resident’s ability to evacuate.", ownerRole: "Administrator", linkKey: "fire_drill" },
  { title: "QA committee meeting held", ruleRef: "R432-270-5(2)(b)", category: "Records & QA", cadence: "quarterly", detail: "Administrator and a health care professional meet at least quarterly to identify and act on quality issues.", ownerRole: "Administrator", linkKey: "qa_meeting" },
  { title: "Service plans reviewed with the care team", ruleRef: "R432-270-13(2)", category: "Resident care", cadence: "quarterly", detail: "Assessments drive service plan revisions; changes in services and the reasons are documented.", ownerRole: "Caregiver" },
  { title: "Simulated disaster drill completed", ruleRef: "R432-270-25(8)(b)(ii)", category: "Emergency & safety", cadence: "semiannual", detail: "Simulated disaster drill held semi-annually and documented.", ownerRole: "Administrator", linkKey: "disaster_drill" },
  { title: "Medication review by licensed professional", ruleRef: "R432-270-18(10)", category: "Medication", cadence: "semiannual", detail: "A licensed health care professional or pharmacist reviews each resident’s medications at least every six months.", ownerRole: "Med tech" },
  { title: "Emergency procedures reviewed with staff and residents", ruleRef: "R432-270-25(8)(b)(i)", category: "Emergency & safety", cadence: "annual", detail: "Annual review of the emergency plan with every staff member and resident, plus unannounced drills.", ownerRole: "Administrator" },
  { title: "Administrator continuing education", ruleRef: "R432-270-8(12)", category: "Staff & training", cadence: "annual", detail: "Six hours of approved continuing professional education annually, at least five of them in person.", ownerRole: "Administrator" },
  { title: "Resident rights and grievance policy reviewed", ruleRef: "R432-270-9", category: "Resident rights", cadence: "annual", detail: "Rights, grievance process and posted notices reviewed with residents and families.", ownerRole: "Administrator" },
  { title: "Policies, procedures and license renewal reviewed", ruleRef: "R432-270-5(1)(c)", category: "Records & QA", cadence: "annual", detail: "Policies current, signed and available; facility license renewed.", ownerRole: "Administrator" },
];

export const CATEGORIES = [
  "Medication", "Food service", "Staff & training", "Environment", "Records & QA", "Emergency & safety", "Resident care", "Resident rights",
] as const;

export const OWNER_ROLES = ["Administrator", "Med tech", "Caregiver", "Maintenance", "Dietary", "Nurse"] as const;
