import { v } from "convex/values";

// How much help a resident needs to get out of the building.
export const ASSISTANCE = ["independent", "standby", "one_assist", "two_assist", "carry"] as const;
export type Assistance = (typeof ASSISTANCE)[number];
export const assistanceValidator = v.union(
  v.literal("independent"), v.literal("standby"), v.literal("one_assist"), v.literal("two_assist"), v.literal("carry"),
);
export const ASSISTANCE_LABELS: Record<Assistance, string> = {
  independent: "Walks out on own",
  standby: "Needs cueing / standby",
  one_assist: "1 staff to assist",
  two_assist: "2 staff to assist",
  carry: "Bed-bound / must be carried",
};
/** Order on the roster: residents who need the most help come first within a floor. */
export const ASSISTANCE_RANK: Record<Assistance, number> = { carry: 0, two_assist: 1, one_assist: 2, standby: 3, independent: 4 };

export const NEEDS = ["walker", "cane", "wheelchair", "scooter", "oxygen", "hearing", "vision", "memory", "night_sedation"] as const;
export type Need = (typeof NEEDS)[number];
export const NEED_LABELS: Record<Need, string> = {
  walker: "Walker",
  cane: "Cane",
  wheelchair: "Wheelchair",
  scooter: "Scooter",
  oxygen: "Oxygen",
  hearing: "Hard of hearing",
  vision: "Low vision",
  memory: "Memory loss / may wander",
  night_sedation: "Hard to wake at night",
};

export const DRILL_TO_ASSISTANCE: Record<"independent" | "assisted" | "unable", Assistance> = {
  independent: "independent", assisted: "one_assist", unable: "two_assist",
};

export const NOTES_MAX = 300;

export function validateProfile(args: { needs: string[]; notes?: string }): string | null {
  const known = new Set<string>(NEEDS);
  if (args.needs.some((n) => !known.has(n))) return "Unknown mobility need";
  if (new Set(args.needs).size !== args.needs.length) return "A need is listed twice";
  if ((args.notes?.trim().length ?? 0) > NOTES_MAX) return `Notes must be ${NOTES_MAX} characters or less`;
  return null;
}

/** Natural sort ("2" before "10") with blanks last. */
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
export function compareText(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return collator.compare(a, b);
}

export type RosterSortable = { floor: string | null; wing: string | null; unit: string | null; assistance: Assistance | null; name: string };

/** Highest floor first (people above ground take longest), then wing, then unit. */
export function compareRoster(a: RosterSortable, b: RosterSortable): number {
  if (a.floor !== b.floor) {
    if (!a.floor) return 1;
    if (!b.floor) return -1;
    return collator.compare(b.floor, a.floor);
  }
  return compareText(a.wing, b.wing) || compareText(a.unit, b.unit) || a.name.localeCompare(b.name);
}

/** Staff it takes to move this resident, for the "staff needed" count. Unknown counts as one. */
export function staffNeeded(a: Assistance | null): number {
  if (a === "independent" || a === "standby") return 0;
  if (a === "two_assist" || a === "carry") return 2;
  return 1;
}
