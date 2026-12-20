import { format } from "date-fns";
import type { AwayInfo } from "@/convex/residentLeaves.ts";
import { LEAVE_SHORT } from "@/convex/residentLeavesLogic.ts";

/** "Out · Hospital since Nov 8", plus the expected return when known. */
export function awayText(away: AwayInfo): string {
  const since = format(new Date(away.outAt), "MMM d");
  if (away.endedAt) return `${LEAVE_SHORT[away.kind]} ${since} – ${format(new Date(away.endedAt), "MMM d, h:mm a")}`;
  const back = away.expectedReturn ? ` · back ~${format(new Date(`${away.expectedReturn}T12:00:00`), "MMM d")}` : "";
  return `${LEAVE_SHORT[away.kind]} since ${since}${back}`;
}

/** Amber pill used on census, med pass and care charting. */
export const AWAY_BADGE = "bg-amber-100 text-amber-900 border border-amber-300";
