import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { format } from "date-fns";
import { toast } from "sonner";
import { plural } from "@/lib/plural.ts";
import { CalendarClock, CheckCircle2, Pencil, Scale, TrendingDown, TrendingUp } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import {
  DEFAULT_INTERVAL_DAYS, INTERVAL_OPTIONS, REVIEW_KINDS, addDaysToDate, describeDue, type ReviewKind,
} from "@/convex/clinicalReviewLogic.ts";
import type { ReviewSummary } from "@/convex/clinicalReviews.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { cn } from "@/lib/utils.ts";

const localToday = () => format(new Date(), "yyyy-MM-dd");
const fmtDay = (d: string) => format(new Date(`${d}T00:00`), "MMM d, yyyy");
const errorText = (err: unknown, fallback: string) =>
  err instanceof ConvexError ? (err.data as { message?: string }).message ?? fallback : fallback;

const STATUS_STYLES = {
  overdue: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
  due_soon: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400",
  ok: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400",
} as const;

type DialogState = { kind: ReviewKind; mode: "schedule" | "complete" } | null;

function ReviewDialog({
  leadId, state, existing, onClose,
}: { leadId: Id<"leads">; state: NonNullable<DialogState>; existing?: ReviewSummary; onClose: () => void }) {
  const schedule = useMutation(api.clinicalReviews.schedule);
  const complete = useMutation(api.clinicalReviews.complete);
  const today = localToday();
  const interval = existing?.intervalDays ?? DEFAULT_INTERVAL_DAYS;
  const [date, setDate] = useState(state.mode === "complete" ? today : existing?.dueDate ?? addDaysToDate(today, interval));
  const [intervalDays, setIntervalDays] = useState(String(interval));
  const [busy, setBusy] = useState(false);
  const label = REVIEW_KINDS[state.kind];

  const submit = async () => {
    setBusy(true);
    try {
      if (state.mode === "complete") {
        const { nextDue } = await complete({ leadId, kind: state.kind, completedDate: date });
        toast.success(`${label} recorded. Next one due ${fmtDay(nextDue)}`);
      } else {
        await schedule({ leadId, kind: state.kind, dueDate: date, intervalDays: Number(intervalDays) });
        toast.success(`${label} scheduled`);
      }
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{state.mode === "complete" ? `Mark ${label.toLowerCase()} done` : `Schedule ${label.toLowerCase()}`}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="review-date">{state.mode === "complete" ? "Completed on" : "Next due"}</Label>
            <Input id="review-date" type="date" value={date} max={state.mode === "complete" ? today : undefined} onChange={(e) => setDate(e.target.value)} />
          </div>
          {state.mode === "complete" ? (
            <p className="text-sm text-muted-foreground">
              The next one will be due {date ? fmtDay(addDaysToDate(date, interval)) : "after this"} ({plural(interval, "day")} later).
            </p>
          ) : (
            <div className="space-y-1.5">
              <Label>Repeat every</Label>
              <Select value={intervalDays} onValueChange={setIntervalDays}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {INTERVAL_OPTIONS.map((d) => (
                    <SelectItem key={d} value={String(d)}>{d === 365 ? "Year" : d === 30 ? "Month" : plural(d, "day")}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={submit} disabled={!date || busy} className="cursor-pointer">{busy && <Spinner />}Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function WeightPanel({ data }: { data: NonNullable<ReturnType<typeof useClinicalStatus>> }) {
  const { weight, weightFlags } = data;
  if (!weight.latest) {
    return (
      <div className="space-y-1">
        <p className="text-sm font-medium">No weight on file</p>
        <p className="text-xs text-muted-foreground">Log a weight with vitals. Residents are weighed monthly.</p>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <div className="flex items-baseline gap-2 flex-wrap">
        <span className="text-2xl font-bold tabular-nums">{weight.latest.weight} lb</span>
        <span className="text-xs text-muted-foreground">on {format(new Date(weight.latest.recordedAt), "MMM d")}</span>
        {weight.weighDue && <Badge className={cn("text-xs", STATUS_STYLES.due_soon)}>Monthly weight due</Badge>}
      </div>
      {weight.changes.length > 0 ? (
        <div className="flex gap-3 flex-wrap text-xs">
          {weight.changes.map((c) => {
            const flagged = -c.pct >= c.threshold;
            const Icon = c.pct < 0 ? TrendingDown : TrendingUp;
            return (
              <span key={c.days} className={cn("flex items-center gap-1", flagged ? "text-red-700 dark:text-red-400 font-semibold" : "text-muted-foreground")}>
                <Icon className="w-3.5 h-3.5" />
                {c.pct > 0 ? "+" : ""}{c.pct}% over {plural(c.days, "day")}
              </span>
            );
          })}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Log another weight to see the trend.</p>
      )}
      {weightFlags.length > 0 && (
        <div className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-xs text-red-800 dark:text-red-300">
          {weightFlags.join(" · ")}. Notify the nurse and physician.
        </div>
      )}
    </div>
  );
}

function useClinicalStatus(leadId: Id<"leads">) {
  const [today] = useState(localToday);
  return useQuery(api.clinicalReviews.forResident, { leadId, today });
}

/** Weight trend plus reassessment and service plan due dates, shown at the top of the Vitals tab. */
export default function WeightAndReviewsCard({ leadId }: { leadId: Id<"leads"> }) {
  const data = useClinicalStatus(leadId);
  const [dialog, setDialog] = useState<DialogState>(null);
  const today = localToday();

  if (data === undefined) return <Skeleton className="h-36 w-full rounded-xl" />;
  if (data === null) return null;

  const byKind = new Map(data.reviews.map((r) => [r.kind, r]));

  return (
    <Card className="py-4">
      <CardContent className="px-4 grid gap-5 md:grid-cols-[1fr_1.2fr]">
        <div className="space-y-2">
          <h3 className="text-sm font-semibold flex items-center gap-1.5"><Scale className="w-4 h-4 text-primary" />Weight</h3>
          <WeightPanel data={data} />
        </div>
        <div className="space-y-2">
          <h3 className="text-sm font-semibold flex items-center gap-1.5"><CalendarClock className="w-4 h-4 text-primary" />Reassessment and service plan</h3>
          <div className="space-y-2">
            {(Object.keys(REVIEW_KINDS) as ReviewKind[]).map((kind) => {
              const r = byKind.get(kind);
              return (
                <div key={kind} className="flex items-center gap-3 rounded-lg border px-3 py-2">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium">{REVIEW_KINDS[kind]}</p>
                    {r ? (
                      <p className="text-xs text-muted-foreground">
                        Due {fmtDay(r.dueDate)}{r.lastCompletedDate ? ` · last done ${fmtDay(r.lastCompletedDate)}` : ""}
                      </p>
                    ) : (
                      <p className="text-xs text-muted-foreground">Not scheduled</p>
                    )}
                  </div>
                  {r && <Badge className={cn("text-xs shrink-0", STATUS_STYLES[r.status])}>{r.status === "ok" ? "On track" : describeDue(r.dueDate, today)}</Badge>}
                  {data.canEdit && (
                    <div className="flex shrink-0">
                      <Button size="icon" variant="ghost" className="h-8 w-8 cursor-pointer" aria-label={`Schedule ${REVIEW_KINDS[kind]}`} onClick={() => setDialog({ kind, mode: "schedule" })}>
                        <Pencil className="w-3.5 h-3.5" />
                      </Button>
                      <Button size="icon" variant="ghost" className="h-8 w-8 cursor-pointer" aria-label={`Mark ${REVIEW_KINDS[kind]} done`} onClick={() => setDialog({ kind, mode: "complete" })}>
                        <CheckCircle2 className="w-4 h-4" />
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </CardContent>
      {dialog && (
        <ReviewDialog key={`${dialog.kind}-${dialog.mode}`} leadId={leadId} state={dialog} existing={byKind.get(dialog.kind)} onClose={() => setDialog(null)} />
      )}
    </Card>
  );
}
