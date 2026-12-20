import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api.js";
import type { Assistance } from "@/convex/evacuationLogic.ts";

export type Roster = NonNullable<FunctionReturnType<typeof api.evacuation.roster>>;
export type RosterRow = Roster["rows"][number];

export const LEAVE_LABELS: Record<NonNullable<RosterRow["out"]>["kind"], string> = {
  hospital: "In hospital", er: "At the ER", rehab: "In rehab", leave: "On leave",
};

export const ASSIST_STYLE: Record<Assistance, string> = {
  independent: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200",
  standby: "bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-200",
  one_assist: "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200",
  two_assist: "bg-orange-200 text-orange-950 dark:bg-orange-900/50 dark:text-orange-100",
  carry: "bg-red-600 text-white",
};

export type FloorGroup = { floor: string | null; rows: RosterRow[] };

/** Rows arrive sorted by floor; split them into one group per floor, keeping that order. */
export function groupByFloor(rows: RosterRow[]): FloorGroup[] {
  const groups: FloorGroup[] = [];
  for (const r of rows) {
    const last = groups[groups.length - 1];
    if (last && last.floor === r.floor) last.rows.push(r);
    else groups.push({ floor: r.floor, rows: [r] });
  }
  return groups;
}

export const floorLabel = (floor: string | null) => (floor ? `Floor ${floor}` : "Floor not set");
