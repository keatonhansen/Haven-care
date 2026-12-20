import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { breakMinutes, formatMinutes, workedMinutes } from "@/convex/timeClockLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Clock } from "lucide-react";
import { dayLabel, timeOf } from "../_lib/format.ts";
import { useNow } from "../_lib/use-now.ts";

/** A staff member's own punches for the current pay period. */
export default function MyPunches({ punches }: { punches: Doc<"time_punches">[] }) {
  const now = useNow(60_000);
  if (punches.length === 0) {
    return (
      <Empty className="border rounded-xl">
        <EmptyHeader>
          <EmptyMedia variant="icon"><Clock /></EmptyMedia>
          <EmptyTitle>No punches this pay period</EmptyTitle>
          <EmptyDescription>Your clock-ins will show here.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  const sorted = [...punches].sort((a, b) => b.clockInAt.localeCompare(a.clockInAt));
  return (
    <div className="divide-y rounded-xl border bg-card">
      {sorted.map((p) => {
        const brk = breakMinutes(p, now);
        return (
          <div key={p._id} className="flex items-center gap-3 px-4 py-3">
            <div className="flex-1 min-w-0">
              <p className="font-medium">{dayLabel(p.workDate)}</p>
              <p className="text-sm text-muted-foreground">
                {timeOf(p.clockInAt)} – {p.clockOutAt ? timeOf(p.clockOutAt) : "now"}
                {brk > 0 ? ` · ${formatMinutes(brk)} break` : ""}
              </p>
            </div>
            {p.source === "manager" || p.editedAt ? <Badge variant="secondary" className="text-xs">Edited</Badge> : null}
            {!p.clockOutAt && <Badge className="text-xs bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400">Open</Badge>}
            <p className="font-semibold tabular-nums w-16 text-right">{formatMinutes(workedMinutes(p, now))}</p>
          </div>
        );
      })}
    </div>
  );
}
