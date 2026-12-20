import { useState } from "react";
import { useQuery } from "convex/react";
import { format, parseISO } from "date-fns";
import { AlertTriangle, CheckCircle2, ChevronDown } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "@/convex/_generated/api.js";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { cn } from "@/lib/utils.ts";
import { SHIFT_LABELS } from "@/lib/care-labels.ts";

const OUTCOME_STYLE: Record<string, string> = {
  missed: "text-red-700 dark:text-red-400",
  refused: "text-amber-700 dark:text-amber-400",
  poor_intake: "text-amber-700 dark:text-amber-400",
};
const OUTCOME_TEXT: Record<string, string> = { missed: "Missed", refused: "Refused", poor_intake: "Poor intake" };
const PREVIEW = 5;

/** Nurse follow-up list: missed, refused and low-intake care over the last 3 days. */
export default function MissedCarePanel({ today, tzOffsetMinutes }: { today: string; tzOffsetMinutes: number }) {
  const report = useQuery(api.careExceptions.recentExceptions, { today, tzOffsetMinutes });
  const [expanded, setExpanded] = useState(false);

  if (report === undefined) return <Skeleton className="h-24 w-full" />;
  if (report === null) return null; // not a nurse / leadership role

  const { totals, rows } = report;
  const shown = expanded ? rows : rows.slice(0, PREVIEW);

  if (rows.length === 0) {
    return (
      <Card className="py-3">
        <CardContent className="px-4 flex items-center gap-3">
          <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
          <p className="text-sm">No missed or refused care in the last 3 days.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="py-4 border-amber-300/60 dark:border-amber-500/30">
      <CardContent className="px-4 space-y-3">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="font-semibold">Care needing follow-up</p>
            <p className="text-xs text-muted-foreground">
              Last 3 days: {totals.missed} missed, {totals.refused} refused, {totals.poorIntake} meals at 25% or less
            </p>
          </div>
          <Link to="/survey-reports" className="text-xs underline text-muted-foreground shrink-0">Full report</Link>
        </div>
        <div className="divide-y rounded-lg border">
          {shown.map((r, i) => (
            <div key={`${r.date}-${r.shift}-${r.leadId}-${r.taskLabel}-${i}`} className="px-3 py-2 flex items-center gap-3 text-sm flex-wrap">
              <span className="w-24 shrink-0 text-xs text-muted-foreground">
                {format(parseISO(r.date), "EEE MMM d")} · {SHIFT_LABELS[r.shift]}
              </span>
              <span className="font-medium min-w-0 break-words">{r.residentName}{r.unitNumber ? ` (${r.unitNumber})` : ""}</span>
              <span className="text-muted-foreground min-w-0 break-words">{r.taskLabel}</span>
              <span className={cn("ml-auto text-xs font-medium", OUTCOME_STYLE[r.outcome])}>
                {OUTCOME_TEXT[r.outcome]}
                {r.outcome === "poor_intake" ? ` (${r.mealPercent}%)` : r.reason ? `: ${r.reason}` : ""}
              </span>
            </div>
          ))}
        </div>
        {rows.length > PREVIEW && (
          <Button variant="ghost" size="sm" onClick={() => setExpanded((e) => !e)} className="cursor-pointer">
            <ChevronDown className={cn("w-4 h-4 mr-1 transition-transform", expanded && "rotate-180")} />
            {expanded ? "Show less" : `Show all ${rows.length}`}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
