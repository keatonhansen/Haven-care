import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { format, formatDistanceToNow, subDays } from "date-fns";
import { toast } from "sonner";
import { CheckCircle2, Clock, HeartPulse, MinusCircle, XCircle } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { cn } from "@/lib/utils.ts";
import { errorMessage } from "@/lib/physician-orders.ts";
import { PRN_FOLLOW_UP_MINUTES, isFollowUpDue, localDay } from "@/lib/med-safety.ts";

type Effectiveness = "effective" | "partial" | "not_effective";

const OPTIONS: { value: Effectiveness; label: string; icon: typeof CheckCircle2; className: string }[] = [
  { value: "effective", label: "Effective", icon: CheckCircle2, className: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300" },
  { value: "partial", label: "Partly", icon: MinusCircle, className: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  { value: "not_effective", label: "Not effective", icon: XCircle, className: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" },
];

export type FollowUpTarget = { _id: Id<"med_administrations">; medName: string; residentName: string; prnReason: string | null };

/** Dialog for recording whether a PRN dose worked. Shared by the Med Pass and Med Safety page. */
export function PrnFollowUpDialog({ target, onClose }: { target: FollowUpTarget | null; onClose: () => void }) {
  const record = useMutation(api.medSafety.recordPrnFollowUp);
  const [value, setValue] = useState<Effectiveness | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const needsNote = value === "not_effective";
  const close = () => { setValue(null); setNote(""); onClose(); };

  const save = async () => {
    if (!target || !value) return;
    setSaving(true);
    try {
      await record({ administrationId: target._id, effectiveness: value, note: note.trim() || undefined });
      toast.success(value === "not_effective" ? "Recorded. The nurse has been alerted." : "Follow-up recorded");
      close();
    } catch (err) {
      toast.error(errorMessage(err, "Could not save follow-up"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Did it work?</DialogTitle>
          <DialogDescription>
            {target?.medName} for {target?.residentName}{target?.prnReason ? `, given for: ${target.prnReason}` : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-3 gap-2">
          {OPTIONS.map((o) => (
            <button
              key={o.value}
              type="button"
              onClick={() => setValue(o.value)}
              className={cn(
                "flex flex-col items-center gap-1 rounded-lg border px-2 py-3 text-xs font-medium transition-colors cursor-pointer",
                value === o.value ? cn(o.className, "border-current") : "hover:bg-accent",
              )}
            >
              <o.icon className="w-5 h-5" /> {o.label}
            </button>
          ))}
        </div>
        <div className="space-y-1.5">
          <Label>{needsNote ? "What happened? *" : "Note (optional)"}</Label>
          <Textarea rows={2} placeholder="Resting comfortably, pain now 2/10" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={close}>Cancel</Button>
          <Button onClick={save} disabled={saving || !value || (needsNote && !note.trim())}>{saving ? "Saving..." : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function PrnFollowUps() {
  // Today and yesterday, in local calendar days
  const dates = useMemo(() => [localDay(new Date()), localDay(subDays(new Date(), 1))], []);
  const rows = useQuery(api.medSafety.listPrnFollowUps, { dates });
  const [target, setTarget] = useState<FollowUpTarget | null>(null);

  if (rows === undefined) {
    return <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}</div>;
  }
  if (rows.length === 0) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon"><HeartPulse /></EmptyMedia>
          <EmptyTitle>All PRN follow-ups done</EmptyTitle>
          <EmptyDescription>About {PRN_FOLLOW_UP_MINUTES} minutes after an as-needed dose is given, it shows up here so staff can record whether it worked.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const now = new Date();
  return (
    <div className="border rounded-xl bg-card divide-y overflow-hidden">
      {rows.map((r) => {
        const due = isFollowUpDue(r.administeredAt, now);
        return (
          <div key={r._id} className="flex flex-col sm:flex-row sm:items-center gap-3 px-4 py-3">
            <div className="flex-1 min-w-0">
              <p className="font-medium text-sm truncate">
                {r.residentName}{r.unitNumber ? ` · Unit ${r.unitNumber}` : ""}
              </p>
              <p className="text-xs text-muted-foreground truncate">
                {r.medName} {r.dose}{r.prnReason ? ` · for ${r.prnReason}` : ""}
              </p>
              {r.administeredAt && (
                <p className="text-xs text-muted-foreground">
                  Given {format(new Date(r.administeredAt), "h:mm a")} ({formatDistanceToNow(new Date(r.administeredAt), { addSuffix: true })})
                </p>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {due
                ? <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">Due</Badge>
                : <Badge variant="secondary" className="gap-1"><Clock className="w-3 h-3" /> Soon</Badge>}
              <Button
                size="sm"
                className="cursor-pointer"
                onClick={() => setTarget({ _id: r._id, medName: `${r.medName} ${r.dose}`, residentName: r.residentName, prnReason: r.prnReason })}
              >
                Record
              </Button>
            </div>
          </div>
        );
      })}
      <PrnFollowUpDialog target={target} onClose={() => setTarget(null)} />
    </div>
  );
}
