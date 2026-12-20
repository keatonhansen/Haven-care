import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "convex/react";
import { ChevronRight, ClipboardCheck, HeartPulse } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { scoreTone, type AreaKey, type ItemStatus } from "@/convex/surveyReadinessLogic.ts";
import { describeDue } from "@/convex/clinicalReviewLogic.ts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { StatusBadge, StatusBanner } from "@/components/status-badge.tsx";
import { STATUS_TONES, type StatusTone } from "@/lib/status-tones.ts";
import { cn } from "@/lib/utils.ts";
import { localDay } from "@/lib/med-safety.ts";

const STATUS_TONE: Record<ItemStatus, StatusTone> = { overdue: "critical", due_soon: "warning", ok: "success" };

function ScoreDial({ score }: { score: number }) {
  const tone = scoreTone(score);
  return (
    <div className={cn("flex size-24 shrink-0 flex-col items-center justify-center rounded-full border-4", STATUS_TONES[tone].border)}>
      <span className={cn("text-3xl font-bold tabular-nums leading-none", STATUS_TONES[tone].text)}>{score}</span>
      <span className="text-[10px] text-muted-foreground uppercase tracking-wide">of 100</span>
    </div>
  );
}

/**
 * Utah survey readiness score with a per-area breakdown. Every overdue or due-soon item links
 * to the screen that fixes it. `compact` shows the top items only (dashboard).
 */
export default function SurveyReadinessWidget({ locationId, compact = false }: { locationId?: Id<"locations">; compact?: boolean }) {
  const [today] = useState(() => localDay(new Date()));
  const data = useQuery(api.surveyReadiness.get, { locationId, today });
  const [area, setArea] = useState<AreaKey | null>(null);

  if (data === undefined) return <Skeleton className="h-64 w-full rounded-xl" />;
  if (data === null) return null;

  const open = data.items.filter((i) => i.status !== "ok" && (!area || i.area === area));
  const shown = compact ? open.slice(0, 5) : open;
  const cprGaps = data.items.filter((i) => i.area === "cpr" && i.status === "overdue").length;

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base"><ClipboardCheck className="size-4 text-primary" />Utah Survey Readiness</CardTitle>
          {compact && (
            <Link to="/compliance?tab=calendar" className="flex items-center gap-0.5 text-xs text-muted-foreground hover:text-primary cursor-pointer">
              Calendar <ChevronRight className="size-3.5" />
            </Link>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {cprGaps > 0 && (
          <StatusBanner tone="critical" icon={HeartPulse} to="/scheduling" action="Fix schedule">
            <span className="font-semibold">24/7 CPR coverage gap:</span> {cprGaps} upcoming shift{cprGaps === 1 ? " has" : "s have"} no CPR-certified staff on duty (R432-270-27(1)).
          </StatusBanner>
        )}
        <div className="flex flex-wrap items-center gap-4">
          <ScoreDial score={data.score} />
          <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
            {data.areas.map((a) => (
              <button key={a.area} type="button" onClick={() => setArea(area === a.area ? null : a.area)}
                aria-pressed={area === a.area} title={a.rule}
                className={cn("rounded-full cursor-pointer outline-offset-2", area === a.area && "ring-2 ring-primary")}>
                <StatusBadge tone={a.tone}>{a.label} · {a.score}</StatusBadge>
              </button>
            ))}
          </div>
        </div>

        {shown.length === 0 ? (
          <p className="rounded-lg border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">
            {area ? "Nothing due in this area." : "Everything is current. Nothing overdue or due in the next two weeks."}
          </p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {shown.map((i) => (
              <li key={i.key}>
                <Link to={i.link} className="flex items-center gap-3 px-3 py-2.5 hover:bg-muted/50 cursor-pointer">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{i.title}</p>
                    <p className="truncate text-xs text-muted-foreground">{i.detail}</p>
                  </div>
                  <StatusBadge tone={STATUS_TONE[i.status]}>
                    {i.dueDate ? describeDue(i.dueDate, today) : "Not on file"}
                  </StatusBadge>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        )}
        {compact && open.length > shown.length && (
          <Link to="/compliance?tab=overview" className="block text-center text-xs font-medium text-primary hover:underline cursor-pointer">
            See all {open.length} items
          </Link>
        )}
      </CardContent>
    </Card>
  );
}
