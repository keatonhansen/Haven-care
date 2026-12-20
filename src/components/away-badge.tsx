import { DoorOpen } from "lucide-react";
import type { AwayInfo } from "@/convex/residentLeaves.ts";
import { AWAY_BADGE, awayText } from "@/lib/away.ts";
import { cn } from "@/lib/utils.ts";

/** Shows that a resident is out of the building (hospital, rehab or leave). */
export default function AwayBadge({ away, className }: { away: AwayInfo; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium w-fit", AWAY_BADGE, className)}>
      <DoorOpen className="size-3 shrink-0" />
      <span className="truncate">Out · {awayText(away)}</span>
    </span>
  );
}
