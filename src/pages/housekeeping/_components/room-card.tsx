import { useState } from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { format } from "date-fns";
import { toast } from "sonner";
import { Check, Shirt, Sparkles, Undo2, Wrench, SkipForward, Settings2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { BoardRow } from "@/convex/housekeeping.ts";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { cn } from "@/lib/utils.ts";
import { DAY_SHORT, FREQUENCY_LABELS, describeDays } from "../_lib/housekeeping.ts";
import SkipDialog from "./skip-dialog.tsx";
import FlagIssueDialog from "./flag-issue-dialog.tsx";
import PlanDialog from "./plan-dialog.tsx";

type Kind = "cleaning" | "laundry";

const errorText = (err: unknown) =>
  err instanceof ConvexError ? (err.data as { message: string }).message : "Couldn't save";

function TaskRow({
  row, kind, date, onSkip,
}: { row: BoardRow; kind: Kind; date: string; onSkip: () => void }) {
  const markTask = useMutation(api.housekeeping.markTask);
  const undoTask = useMutation(api.housekeeping.undoTask);
  const [busy, setBusy] = useState(false);
  const log = kind === "cleaning" ? row.cleaning : row.laundry;
  const Icon = kind === "cleaning" ? Sparkles : Shirt;
  const label = kind === "cleaning" ? "Room cleaning" : "Laundry";

  const run = async (fn: () => Promise<null>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center gap-3 flex-wrap">
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <Icon className="w-4 h-4 text-primary shrink-0" />
        <div className="min-w-0">
          <p className="text-sm font-medium">{label}</p>
          {log && (
            <p className={cn("text-xs break-words", log.status === "done" ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400")}>
              {log.status === "done" ? "Done" : `Skipped: ${log.skipReason}`} · {log.completedByName}, {format(new Date(log.completedAt), "h:mm a")}
            </p>
          )}
        </div>
      </div>
      {log ? (
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => run(() => undoTask({ leadId: row.leadId, date, kind }))} className="h-10 cursor-pointer text-muted-foreground">
          {busy ? <Spinner /> : <Undo2 className="w-4 h-4 mr-1" />}Undo
        </Button>
      ) : (
        <div className="flex gap-2">
          <Button variant="secondary" onClick={onSkip} className="h-11 cursor-pointer">
            <SkipForward className="w-4 h-4 mr-1" />Skip
          </Button>
          <Button disabled={busy} onClick={() => run(() => markTask({ leadId: row.leadId, date, kind, status: "done" }))} className="h-11 min-w-24 cursor-pointer">
            {busy ? <Spinner /> : <Check className="w-4 h-4 mr-1" />}Done
          </Button>
        </div>
      )}
    </div>
  );
}

export default function RoomCard({ row, date, canEditPlan }: { row: BoardRow; date: string; canEditPlan: boolean }) {
  const [skipKind, setSkipKind] = useState<Kind | null>(null);
  const [flagOpen, setFlagOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const unitLabel = row.unitNumber ? `Apt ${row.unitNumber}` : "No apartment";

  const tasks: Kind[] = [
    ...(row.cleaningDue ? (["cleaning"] as const) : []),
    ...(row.laundryDue ? (["laundry"] as const) : []),
  ];
  const allDone = tasks.length > 0 && tasks.every((k) => (k === "cleaning" ? row.cleaning : row.laundry));

  return (
    <Card className={cn("py-0 overflow-hidden", allDone && "bg-muted/40")}>
      <CardContent className="p-0 flex flex-col sm:flex-row">
        <div className="sm:w-28 shrink-0 bg-muted/50 px-4 py-3 flex sm:flex-col items-center sm:items-start sm:justify-center gap-2 sm:gap-0.5 border-b sm:border-b-0 sm:border-r">
          <span className="text-xl font-bold tabular-nums leading-tight">{row.unitNumber ?? "–"}</span>
          <span className="text-xs text-muted-foreground">{row.unitNumber ? "Apartment" : "No apt set"}</span>
          {allDone && <Badge className="sm:mt-1 ml-auto sm:ml-0 bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">Complete</Badge>}
        </div>

        <div className="flex-1 min-w-0 px-4 py-3 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-semibold break-words">{row.residentName}</p>
              <p className="text-xs text-muted-foreground">
                {FREQUENCY_LABELS[row.frequency]} ({describeDays(row.frequency, row.cleaningDays)})
                {row.laundryService && ` · Laundry ${DAY_SHORT[row.laundryDay]}`}
                {!row.isCustomPlan && " · default for care level"}
              </p>
            </div>
            <div className="flex gap-1 shrink-0">
              <Button variant="ghost" size="icon" onClick={() => setFlagOpen(true)} className="h-10 w-10 cursor-pointer" aria-label="Flag maintenance issue" title="Flag maintenance issue">
                <Wrench className="w-4 h-4" />
              </Button>
              {canEditPlan && (
                <Button variant="ghost" size="icon" onClick={() => setPlanOpen(true)} className="h-10 w-10 cursor-pointer" aria-label="Edit cleaning plan" title="Edit cleaning plan">
                  <Settings2 className="w-4 h-4" />
                </Button>
              )}
            </div>
          </div>

          {row.planNotes && <p className="text-sm bg-muted/60 rounded-md px-2.5 py-1.5 break-words">{row.planNotes}</p>}

          {tasks.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing scheduled this day.</p>
          ) : (
            <div className="space-y-3 divide-y">
              {tasks.map((k) => (
                <div key={k} className="pt-3 first:pt-0">
                  <TaskRow row={row} kind={k} date={date} onSkip={() => setSkipKind(k)} />
                </div>
              ))}
            </div>
          )}
        </div>
      </CardContent>

      {skipKind && (
        <SkipDialog open onClose={() => setSkipKind(null)} leadId={row.leadId} date={date} kind={skipKind} residentName={row.residentName} />
      )}
      <FlagIssueDialog open={flagOpen} onClose={() => setFlagOpen(false)} leadId={row.leadId} unitLabel={`${unitLabel}, ${row.residentName}`} />
      {planOpen && <PlanDialog open onClose={() => setPlanOpen(false)} row={row} />}
    </Card>
  );
}
