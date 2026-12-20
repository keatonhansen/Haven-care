import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { Check, ChevronDown, ExternalLink, History, Leaf, Trash2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { MAX_INTERVAL_DAYS, statusText } from "@/convex/pmScheduleLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { LEVEL_BAR, LEVEL_STYLE, SOURCE_LINK, displayDate, everyText, localToday, seasonText } from "../_lib/schedule.ts";
import type { ScheduledTask } from "../_lib/schedule.ts";

type Props = { task: ScheduledTask; locationId: Id<"locations">; canEdit: boolean };

function LogHistory({ locationId, taskKey }: { locationId: Id<"locations">; taskKey: string }) {
  const logs = useQuery(api.pmSchedule.history, { locationId, taskKey });
  const remove = useMutation(api.pmSchedule.deleteLog);
  const { confirm, ConfirmDialog } = useConfirm();

  if (logs === undefined) return <Skeleton className="h-10 w-full" />;
  if (!logs || logs.length === 0) return <p className="text-xs text-muted-foreground">No entries yet.</p>;

  const onDelete = async (id: Id<"pm_logs">, day: string) => {
    if (!(await confirm({ title: "Remove this entry?", description: `The entry from ${displayDate(day)} will be removed from the record.`, confirmLabel: "Remove", destructive: true }))) return;
    try {
      await remove({ id });
      toast.success("Entry removed");
    } catch (err) {
      toast.error(errorText(err, "Couldn't remove the entry"));
    }
  };

  return (
    <ul className="divide-y rounded-lg border bg-background">
      {ConfirmDialog}
      {logs.map((l) => (
        <li key={l._id} className="flex items-start gap-2 px-3 py-2 text-xs">
          <div className="flex-1 min-w-0">
            <p className="font-medium">{displayDate(l.doneOn)} · {l.doneByName}</p>
            {l.note && <p className="text-muted-foreground break-words">{l.note}</p>}
          </div>
          {l.canDelete && (
            <Button size="icon" variant="ghost" className="h-6 w-6 cursor-pointer" aria-label="Remove entry" onClick={() => onDelete(l._id, l.doneOn)}>
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

function IntervalEditor({ task, locationId }: Omit<Props, "canEdit">) {
  const save = useMutation(api.pmSchedule.setInterval);
  const [value, setValue] = useState(String(task.days));
  const num = Number(value);
  const changed = num !== task.days;
  const valid = Number.isInteger(num) && num >= 1 && num <= MAX_INTERVAL_DAYS;

  const apply = async (days: number | null) => {
    try {
      await save({ locationId, taskKey: task.key, days });
      if (days === null && task.defaultDays) setValue(String(task.defaultDays));
      toast.success("Interval updated");
    } catch (err) {
      toast.error(errorText(err, "Couldn't change the interval"));
    }
  };

  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="space-y-1">
        <Label htmlFor={`iv-${task.key}`} className="text-xs">Repeat every (days)</Label>
        <Input id={`iv-${task.key}`} type="number" min={1} max={MAX_INTERVAL_DAYS} value={value} onChange={(e) => setValue(e.target.value)} className="h-8 w-24" />
      </div>
      <Button size="sm" variant="secondary" disabled={!changed || !valid} onClick={() => apply(num)} className="cursor-pointer">Save</Button>
      {task.defaultDays !== null && task.days !== task.defaultDays && (
        <Button size="sm" variant="ghost" onClick={() => apply(null)} className="cursor-pointer">Use suggested ({task.defaultDays})</Button>
      )}
    </div>
  );
}

function LogForm({ task, locationId }: Omit<Props, "canEdit">) {
  const log = useMutation(api.pmSchedule.logTask);
  const [day, setDay] = useState(localToday);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      await log({ locationId, taskKey: task.key, doneOn: day, note: note.trim() || undefined });
      toast.success(`Logged: ${task.name}`);
      setNote("");
      setDay(localToday());
    } catch (err) {
      toast.error(errorText(err, "Couldn't log the task"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="space-y-1">
        <Label htmlFor={`d-${task.key}`} className="text-xs">Date done</Label>
        <Input id={`d-${task.key}`} type="date" value={day} max={localToday()} onChange={(e) => setDay(e.target.value)} className="h-8 w-40" />
      </div>
      <div className="space-y-1 flex-1 min-w-40">
        <Label htmlFor={`n-${task.key}`} className="text-xs">Note (optional)</Label>
        <Input id={`n-${task.key}`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Replaced 4 filters, 2nd floor" className="h-8" maxLength={500} />
      </div>
      <Button size="sm" disabled={!day || day > localToday() || busy} onClick={submit} className="cursor-pointer">
        {busy ? <Spinner /> : <Check className="w-4 h-4" />}Log it
      </Button>
    </div>
  );
}

/** One schedule task: status, quick log, and (expanded) history and interval. */
export default function TaskRow({ task, locationId, canEdit }: Props) {
  const [open, setOpen] = useState(false);
  const remove = useMutation(api.pmSchedule.removeCustomTask);
  const { confirm, ConfirmDialog } = useConfirm();
  const { level } = task.status;
  const link = task.source ? SOURCE_LINK[task.source] : null;

  const onRemove = async () => {
    if (!(await confirm({ title: "Remove this task?", description: "It comes off the schedule. Past entries stay in the record.", confirmLabel: "Remove", destructive: true }))) return;
    try {
      await remove({ locationId, taskKey: task.key });
      toast.success("Task removed");
    } catch (err) {
      toast.error(errorText(err, "Couldn't remove the task"));
    }
  };

  return (
    <div className="relative overflow-hidden rounded-xl border bg-card">
      {ConfirmDialog}
      <span className={cn("absolute inset-y-0 left-0 w-1", LEVEL_BAR[level])} aria-hidden />
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-start gap-3 py-3 pl-4 pr-3 text-left cursor-pointer hover:bg-muted/40">
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium leading-snug">{task.name}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <span>{everyText(task.days)}</span>
            {task.months && <span className="inline-flex items-center gap-1"><Leaf className="w-3 h-3" />{seasonText(task.months)}</span>}
            {task.lastDay && <span>Last done {displayDate(task.lastDay)}{task.lastBy ? ` by ${task.lastBy}` : ""}</span>}
            {task.custom && <Badge variant="secondary" className="h-5 text-[10px]">Your task</Badge>}
          </p>
        </div>
        <Badge className={cn("shrink-0", LEVEL_STYLE[level])}>{statusText(task.status)}</Badge>
        <ChevronDown className={cn("w-4 h-4 mt-0.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="space-y-4 border-t bg-muted/30 py-3 pl-4 pr-3">
          {link ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">This task updates automatically from the</span>
              <Button asChild size="sm" variant="secondary" className="cursor-pointer">
                <Link to={link.to}>{link.label}<ExternalLink className="w-3.5 h-3.5" /></Link>
              </Button>
            </div>
          ) : (
            <>
              <LogForm task={task} locationId={locationId} />
              <div className="space-y-1.5">
                <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><History className="w-3.5 h-3.5" />Recent entries</p>
                <LogHistory locationId={locationId} taskKey={task.key} />
              </div>
            </>
          )}
          {canEdit && (
            <div className="flex flex-wrap items-end justify-between gap-2">
              <IntervalEditor task={task} locationId={locationId} />
              {task.custom && (
                <Button size="sm" variant="ghost" onClick={onRemove} className="cursor-pointer text-destructive hover:text-destructive">
                  <Trash2 className="w-4 h-4" />Remove task
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
