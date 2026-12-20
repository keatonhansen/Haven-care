import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { CheckCircle2, ClipboardCheck, Plus, XCircle } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { INSPECTION_POLICY_DAYS, SAFETY_ITEMS } from "@/convex/buildingLogic.ts";
import { addDays } from "@/convex/timeClockLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import { dateLabel } from "@/pages/training/_lib/status.ts";

const LABELS: Record<string, string> = Object.fromEntries(SAFETY_ITEMS.map((i) => [i.key, i.label]));
type Answer = { ok: boolean | null; note: string };

function InspectionDialog({ locationId, onClose }: { locationId: Id<"locations">; onClose: () => void }) {
  const record = useMutation(api.building.recordInspection);
  const [date, setDate] = useState(todayLocal());
  const [answers, setAnswers] = useState<Record<string, Answer>>(() =>
    Object.fromEntries(SAFETY_ITEMS.map((i) => [i.key, { ok: null, note: "" }])));
  const [followUp, setFollowUp] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (key: string, patch: Partial<Answer>) => setAnswers((a) => ({ ...a, [key]: { ...a[key], ...patch } }));
  const answered = Object.entries(answers).filter(([, a]) => a.ok !== null);
  const missingNote = answered.some(([, a]) => a.ok === false && !a.note.trim());

  const save = async () => {
    setBusy(true);
    try {
      await record({
        locationId, inspectionDate: date, followUp: followUp.trim() || undefined,
        results: answered.map(([key, a]) => ({ key, ok: a.ok === true, note: a.note.trim() || undefined })),
      });
      toast.success("Inspection saved");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the inspection"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Safety inspection</DialogTitle>
          <DialogDescription>Walk the building and mark each item. Skip items that don't apply.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5 max-w-44">
            <Label htmlFor="si-date">Date</Label>
            <Input id="si-date" type="date" value={date} max={todayLocal()} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="divide-y rounded-lg border">
            {SAFETY_ITEMS.map((item) => {
              const a = answers[item.key];
              return (
                <div key={item.key} className="p-2.5 space-y-2">
                  <div className="flex items-center gap-2">
                    <p className="flex-1 text-sm">{item.label}</p>
                    <Button size="sm" variant={a.ok === true ? "default" : "ghost"} className="h-7 px-2 cursor-pointer" onClick={() => set(item.key, { ok: a.ok === true ? null : true })} aria-label="OK">
                      <CheckCircle2 className="w-4 h-4" />OK
                    </Button>
                    <Button size="sm" variant={a.ok === false ? "destructive" : "ghost"} className="h-7 px-2 cursor-pointer" onClick={() => set(item.key, { ok: a.ok === false ? null : false })} aria-label="Problem">
                      <XCircle className="w-4 h-4" />Problem
                    </Button>
                  </div>
                  {a.ok === false && (
                    <Input value={a.note} onChange={(e) => set(item.key, { note: e.target.value })} placeholder="What's wrong?" className="h-8 text-sm" />
                  )}
                </div>
              );
            })}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="si-follow">Follow-up plan</Label>
            <Textarea id="si-follow" rows={2} value={followUp} onChange={(e) => setFollowUp(e.target.value)} placeholder="Work order created for hallway light, recheck Friday" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button disabled={answered.length === 0 || missingNote || busy} onClick={save} className="cursor-pointer">{busy && <Spinner />}Save inspection</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Administrator walk-through inspections. Utah requires "regular" documented inspections. */
export default function InspectionLog({ locationId }: { locationId: Id<"locations"> | undefined }) {
  const data = useQuery(api.building.listInspections, { locationId });
  const [adding, setAdding] = useState(false);

  if (data === undefined) return <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}</div>;
  if (data === null || !data.locationId) return <p className="text-sm text-muted-foreground">Pick a community to see its log.</p>;
  const last = data.inspections[0];
  const due = last ? addDays(last.inspectionDate, INSPECTION_POLICY_DAYS) : null;
  const late = !due || due < todayLocal();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex-1 text-sm text-muted-foreground">
          The administrator walks the building and records what they found. Utah asks for regular inspections, so this tracks a monthly schedule.
        </p>
        {data.canRecord && <Button size="sm" onClick={() => setAdding(true)} className="cursor-pointer"><Plus className="w-4 h-4" />New inspection</Button>}
      </div>
      <div className={cn("rounded-xl border p-3", late ? "border-amber-400/60 bg-amber-50/60 dark:bg-amber-950/20" : "bg-card")}>
        <p className="text-xs text-muted-foreground">Next inspection</p>
        <p className={cn("text-lg font-semibold", late && "text-amber-700 dark:text-amber-400")}>
          {due ? `${late ? "Overdue since" : "Due"} ${dateLabel(due)}` : "None on file, do one now"}
        </p>
      </div>
      {data.inspections.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><ClipboardCheck /></EmptyMedia>
            <EmptyTitle>No inspections yet</EmptyTitle>
            <EmptyDescription>{data.canRecord ? "Record your first walk-through." : "The administrator records inspections here."}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-2">
          {data.inspections.map((i) => {
            const problems = i.results.filter((r) => !r.ok);
            return (
              <div key={i._id} className="rounded-xl border bg-card p-3 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium text-sm flex-1">{dateLabel(i.inspectionDate)} · {i.inspectorName}</p>
                  <span className={cn("text-xs font-medium", problems.length ? "text-red-700 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400")}>
                    {problems.length ? `${problems.length} problem${problems.length === 1 ? "" : "s"}` : `All ${i.results.length} items OK`}
                  </span>
                </div>
                {problems.map((p) => (
                  <p key={p.key} className="text-xs"><span className="text-muted-foreground">{LABELS[p.key] ?? p.key}:</span> {p.note}</p>
                ))}
                {i.followUp && <p className="text-xs italic text-muted-foreground">Follow-up: {i.followUp}</p>}
              </div>
            );
          })}
        </div>
      )}
      {adding && <InspectionDialog locationId={data.locationId} onClose={() => setAdding(false)} />}
    </div>
  );
}
