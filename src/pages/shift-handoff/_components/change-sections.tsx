import { useState } from "react";
import { format } from "date-fns";
import { ArrowRight, ChevronDown, CircleCheck, ClipboardCheck, History } from "lucide-react";
import { Link } from "react-router-dom";
import type { HandoffReport, HandoffResident } from "@/convex/handoff.ts";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { CHANGE_LABELS, type ChangeItem } from "@/convex/handoffChangesLogic.ts";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { StatusBadge } from "@/components/status-badge.tsx";
import { STATUS_TONES } from "@/lib/status-tones.ts";
import { cn } from "@/lib/utils.ts";
import ResidentHeading from "./resident-heading.tsx";
import ResidentNotes from "./resident-notes.tsx";
import type { Target } from "../_lib/target.ts";

/** One quiet line instead of an empty card, so a calm shift doesn't take up the screen. */
export function SlimLine({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <p data-testid={testId} className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm text-muted-foreground">
      <CircleCheck className={cn("size-4 shrink-0", STATUS_TONES.success.icon)} aria-hidden />
      {children}
    </p>
  );
}

const when = (item: ChangeItem) => [item.at ? format(new Date(item.at), "h:mm a") : null, item.by].filter(Boolean).join(" · ");
// Longest-overdue first; the rest fold away so sign-off stays within reach
const OVERDUE_PREVIEW = 5;

type ResidentLookup = Map<Id<"leads">, HandoffResident>;

/** The first thing on the handoff: what's different from the last time anyone looked. */
export function ChangesSection({ report, residents, target }: { report: HandoffReport; residents: ResidentLookup; target: Target }) {
  const total = report.changes.reduce((n, g) => n + g.items.length, 0);
  const window = `${format(new Date(report.shiftStart), "h:mm a")} to ${format(new Date(report.shiftEnd), "h:mm a")}`;
  if (total === 0) {
    return <SlimLine testId="no-changes">No changes since last shift <span className="text-xs">({window})</span></SlimLine>;
  }
  return (
    <section aria-labelledby="changes-title" className="space-y-2">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h2 id="changes-title" className="text-lg font-semibold flex items-center gap-2"><History className="size-5 text-primary" />Changed since last shift</h2>
        <span className="text-sm text-muted-foreground">{total} change{total === 1 ? "" : "s"} for {report.changes.length} resident{report.changes.length === 1 ? "" : "s"} · {window}</span>
      </div>
      <Card className="py-0 gap-0 divide-y overflow-hidden" data-testid="changes-list">
        {report.changes.map((group) => {
          const resident = group.leadId ? residents.get(group.leadId) : undefined;
          return (
            <div key={group.key} className={cn("px-4 py-3 space-y-2 border-l-4", STATUS_TONES[group.tone === "info" ? "info" : group.tone].border)}>
              <ResidentHeading leadId={group.leadId} name={group.residentName} unit={group.unitNumber} tab={group.items[0].tab} safety={resident?.safety} />
              <ul className="space-y-1.5">
                {group.items.map((item) => (
                  <li key={item.key} className="flex flex-wrap items-start gap-x-2 gap-y-1">
                    <StatusBadge tone={item.tone}>{CHANGE_LABELS[item.kind]}</StatusBadge>
                    <div className="min-w-0 flex-1 basis-48">
                      <p className="text-sm break-words">{item.text}</p>
                      {when(item) && <p className="text-xs text-muted-foreground">{when(item)}</p>}
                    </div>
                    {item.leadId && (
                      <Link
                        to={`/residents/${item.leadId}?tab=${item.tab}`}
                        className="no-print inline-flex min-h-8 items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer max-md:min-h-11"
                      >
                        Open<ArrowRight className="size-3" aria-hidden /><span className="sr-only"> {group.residentName}'s record</span>
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
              {resident && <ResidentNotes leadId={resident.leadId} residentName={resident.residentName} notes={resident.notes} target={target} />}
            </div>
          );
        })}
      </Card>
    </section>
  );
}

/** Reassessments and service plan reviews past due, with a way straight into the form. */
export function OverdueSection({ report }: { report: HandoffReport }) {
  const [expanded, setExpanded] = useState(false);
  const rows = report.overdueReviews;
  if (rows.length === 0) return <SlimLine testId="no-overdue">No overdue reassessments</SlimLine>;
  const shown = expanded ? rows : rows.slice(0, OVERDUE_PREVIEW);
  return (
    <section aria-labelledby="overdue-title" className="space-y-2">
      <h2 id="overdue-title" className="text-lg font-semibold flex items-center gap-2">
        <ClipboardCheck className={cn("size-5", STATUS_TONES.warning.icon)} />Overdue reassessments
        <StatusBadge tone="warning">{rows.length}</StatusBadge>
      </h2>
      <Card className={cn("py-0 gap-0 divide-y overflow-hidden border", STATUS_TONES.warning.border)} data-testid="overdue-list">
        {shown.map((r) => (
          <div key={r.id} className="px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-2 bg-amber-50/40">
            <div className="min-w-0 flex-1 basis-56 space-y-1">
              <ResidentHeading leadId={r.leadId} name={r.residentName} unit={r.unitNumber} tab={r.kind === "service_plan" ? "service_plan" : "assessments"} />
              <p className="text-sm">
                {r.label} · <span className={cn("font-semibold", STATUS_TONES.warning.text)}>{r.daysOverdue} day{r.daysOverdue === 1 ? "" : "s"} overdue</span>
                <span className="text-muted-foreground"> (was due {format(new Date(`${r.dueDate}T00:00:00`), "MMM d")})</span>
              </p>
            </div>
            <Button asChild size="sm" variant="secondary" className="no-print h-11 sm:h-9 cursor-pointer">
              <Link to={`/residents/${r.leadId}?tab=${r.kind === "service_plan" ? "service_plan" : "assessments"}`}>
                Start {r.kind === "service_plan" ? "review" : "assessment"}<ArrowRight className="size-4 ml-1" />
              </Link>
            </Button>
          </div>
        ))}
        {rows.length > OVERDUE_PREVIEW && (
          <Button variant="ghost" onClick={() => setExpanded((e) => !e)} className="no-print w-full rounded-none h-11 cursor-pointer">
            <ChevronDown className={cn("size-4 mr-1 transition-transform", expanded && "rotate-180")} />
            {expanded ? "Show fewer" : `Show all ${rows.length} overdue`}
          </Button>
        )}
      </Card>
    </section>
  );
}
