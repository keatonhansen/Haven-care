import { useState } from "react";
import { CalendarCheck, ChevronRight, Pill } from "lucide-react";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { cn } from "@/lib/utils.ts";
import { MEETING_BADGE, REVIEW_BADGE, quarterLabel, dayLabel, type QuarterRow } from "../_lib/format.ts";
import ReviewSheet from "./review-sheet.tsx";

/** One card per quarter: incidents, med errors, review sign-off and committee status. */
export default function QuarterBoard({ locationId, quarters, canSign }: { locationId: Id<"locations">; quarters: QuarterRow[]; canSign: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        The administrator reviews every injury, accident and incident at least quarterly and documents corrective action. Reviews are due within 30 days after a quarter ends.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {quarters.map((q) => {
          const review = REVIEW_BADGE[q.reviewStatus];
          const meeting = MEETING_BADGE[q.meetingStatus];
          return (
            <Card
              key={q.quarter}
              onClick={() => setOpen(q.quarter)}
              className={cn("cursor-pointer hover:shadow-md transition-shadow py-4", q.reviewStatus === "overdue" && "border-red-300 dark:border-red-800")}
            >
              <CardContent className="px-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{quarterLabel(q.quarter)}</p>
                    <p className="text-xs text-muted-foreground">{dayLabel(q.start)} – {dayLabel(q.end)}</p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-muted-foreground mt-1" />
                </div>
                <div className="flex gap-4 text-sm">
                  <span><span className="font-semibold">{q.incidents}</span> <span className="text-muted-foreground">incident{q.incidents === 1 ? "" : "s"}</span></span>
                  <span className="flex items-center gap-1"><Pill className="w-3.5 h-3.5 text-muted-foreground" /><span className="font-semibold">{q.medicationErrors}</span> <span className="text-muted-foreground">med error{q.medicationErrors === 1 ? "" : "s"}</span></span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Badge className={cn("text-xs", review.className)}>{review.label}{q.reviewSignedBy ? ` · ${q.reviewSignedBy}` : ""}</Badge>
                  <Badge className={cn("text-xs gap-1", meeting.className)}><CalendarCheck className="w-3 h-3" />{meeting.label}{q.meetings > 1 ? ` (${q.meetings})` : ""}</Badge>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
      <ReviewSheet locationId={locationId} quarter={open} canSign={canSign} onClose={() => setOpen(null)} />
    </div>
  );
}
