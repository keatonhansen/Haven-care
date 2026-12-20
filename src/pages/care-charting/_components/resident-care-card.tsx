import { useState } from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { format } from "date-fns";
import { toast } from "sonner";
import { Check, ChevronRight, Settings2, Undo2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { BoardResident, BoardTask } from "@/convex/careCharting.ts";
import type { Shift } from "@/convex/careChartingLogic.ts";
import { POOR_INTAKE_PERCENT } from "@/convex/careChartingLogic.ts";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { cn } from "@/lib/utils.ts";
import { ASSIST_LABELS, CARE_TYPE_ICONS } from "@/lib/care-labels.ts";
import ChartDialog from "./chart-dialog.tsx";
import TaskSetupDialog from "./task-setup-dialog.tsx";
import AwayBadge from "@/components/away-badge.tsx";

type Status = "done" | "refused" | "not_needed";

function chartSummary(task: BoardTask): { text: string; tone: string } | null {
  const c = task.chart;
  if (!c) return null;
  const who = `${c.chartedByName}, ${format(new Date(c.chartedAt), "h:mm a")}`;
  if (c.status === "done") {
    const poor = c.mealPercent !== null && c.mealPercent <= POOR_INTAKE_PERCENT;
    return {
      text: `${c.mealPercent !== null ? `Ate ${c.mealPercent}%` : "Done"} · ${who}`,
      tone: poor ? "text-amber-700 dark:text-amber-400" : "text-emerald-700 dark:text-emerald-400",
    };
  }
  return {
    text: `${c.status === "refused" ? "Refused" : "Not needed"}: ${c.reason} · ${who}`,
    tone: c.status === "refused" ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground",
  };
}

function TaskRow({ task, resident, date, shift }: { task: BoardTask; resident: BoardResident; date: string; shift: Shift }) {
  const chart = useMutation(api.careCharting.chart);
  const undo = useMutation(api.careCharting.undoChart);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<Status | null>(null);
  const Icon = CARE_TYPE_ICONS[task.type];
  const summary = chartSummary(task);

  const run = async (fn: () => Promise<null>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      toast.error(err instanceof ConvexError ? (err.data as { message: string }).message : "Couldn't save");
    } finally {
      setBusy(false);
    }
  };

  // Meals need an intake %, so "Done" opens the picker instead of saving straight away
  const tapDone = () =>
    task.type === "meal" ? setDialog("done") : run(() => chart({ taskId: task._id, date, shift, status: "done" }));

  return (
    <div className="flex items-center gap-3 py-2.5 flex-wrap">
      <div className={cn("rounded-full p-2 shrink-0", task.chart ? "bg-muted" : "bg-primary/10")}>
        <Icon className={cn("w-4 h-4", task.chart ? "text-muted-foreground" : "text-primary")} />
      </div>
      <div className="flex-1 min-w-36">
        <p className={cn("text-sm font-medium break-words", task.chart && "text-muted-foreground")}>{task.label}</p>
        {summary ? (
          <p className={cn("text-xs break-words", summary.tone)}>{summary.text}</p>
        ) : (
          (task.assistLevel || task.instructions || task.frequency) && (
            <p className="text-xs text-muted-foreground break-words">
              {[task.assistLevel ? ASSIST_LABELS[task.assistLevel] : null, task.frequency, task.instructions].filter(Boolean).join(" · ")}
            </p>
          )
        )}
        {!task.chart && task.goal && <p className="text-xs text-muted-foreground break-words italic">Goal: {task.goal}</p>}
      </div>
      {task.chart ? (
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => run(() => undo({ taskId: task._id, date, shift }))} className="h-10 cursor-pointer text-muted-foreground">
          {busy ? <Spinner /> : <Undo2 className="w-4 h-4 mr-1" />}Undo
        </Button>
      ) : (
        <div className="flex gap-2 ml-auto">
          <Button variant="secondary" onClick={() => setDialog("refused")} className="h-11 cursor-pointer" aria-label={`More options for ${task.label}`}>
            Other<ChevronRight className="w-4 h-4 ml-0.5" />
          </Button>
          <Button disabled={busy} onClick={tapDone} className="h-11 min-w-24 cursor-pointer">
            {busy ? <Spinner /> : <Check className="w-4 h-4 mr-1" />}{task.type === "meal" ? "Ate..." : "Done"}
          </Button>
        </div>
      )}
      {dialog && (
        <ChartDialog
          open onClose={() => setDialog(null)} task={task} residentName={resident.residentName}
          date={date} shift={shift} initialStatus={dialog}
        />
      )}
    </div>
  );
}

type Props = { resident: BoardResident; date: string; shift: Shift; canEdit: boolean };

export default function ResidentCareCard({ resident, date, shift, canEdit }: Props) {
  const [setupOpen, setSetupOpen] = useState(false);
  const done = resident.tasks.filter((t) => t.chart).length;
  const total = resident.tasks.length;
  const complete = total > 0 && done === total;
  // Out for this shift with nothing charted: nothing to do. Charting anything shows the tasks again.
  const outNow = !!resident.away && done === 0;

  return (
    <Card className={cn("py-0 overflow-hidden", (complete || outNow) && "bg-muted/40")}>
      <CardContent className="p-0 flex flex-col sm:flex-row">
        <div className="sm:w-28 shrink-0 bg-muted/50 px-4 py-3 flex sm:flex-col items-center sm:items-start sm:justify-center gap-2 sm:gap-0.5 border-b sm:border-b-0 sm:border-r">
          <span className="text-xl font-bold tabular-nums leading-tight">{resident.unitNumber ?? "–"}</span>
          <span className="text-xs text-muted-foreground">{resident.unitNumber ? "Apartment" : "No apt set"}</span>
          {total > 0 && !outNow && (
            <Badge className={cn("sm:mt-1 ml-auto sm:ml-0", complete ? "bg-emerald-100 text-emerald-700" : "bg-primary/10 text-primary")}>
              {done}/{total}
            </Badge>
          )}
        </div>
        <div className="flex-1 min-w-0 px-4 py-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <p className="font-semibold break-words">{resident.residentName}</p>
              <p className="text-xs text-muted-foreground break-words">
                {[resident.careLevel, resident.mobilityAids ? `Uses ${resident.mobilityAids}` : null].filter(Boolean).join(" · ") || "No care level set"}
              </p>
              {resident.away && <AwayBadge away={resident.away} />}
            </div>
            {canEdit && (
              <Button variant="ghost" size="icon" onClick={() => setSetupOpen(true)} className="h-10 w-10 shrink-0 cursor-pointer" aria-label="Shift care plan" title="Shift care plan">
                <Settings2 className="w-4 h-4" />
              </Button>
            )}
          </div>

          {outNow ? (
            <p className="pt-2 text-sm text-muted-foreground">Out of the building this shift. No care to chart.</p>
          ) : total === 0 ? (
            <div className="pt-2 flex items-center gap-3 flex-wrap">
              <p className="text-sm text-muted-foreground">
                {resident.totalTasks === 0 ? "No care plan items yet." : "No care plan items on this shift."}
              </p>
              {canEdit && resident.totalTasks === 0 && (
                <Button size="sm" variant="secondary" onClick={() => setSetupOpen(true)} className="cursor-pointer">Set up care plan</Button>
              )}
            </div>
          ) : (
            <div className="divide-y">
              {resident.tasks.map((t) => <TaskRow key={t._id} task={t} resident={resident} date={date} shift={shift} />)}
            </div>
          )}
        </div>
      </CardContent>
      {setupOpen && <TaskSetupDialog open onClose={() => setSetupOpen(false)} leadId={resident.leadId} residentName={resident.residentName} />}
    </Card>
  );
}
