import { useState } from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { BoardTask } from "@/convex/careCharting.ts";
import type { Shift } from "@/convex/careChartingLogic.ts";
import { MEAL_PERCENTS } from "@/convex/careChartingLogic.ts";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Label } from "@/components/ui/label.tsx";
import { cn } from "@/lib/utils.ts";
import { NOT_NEEDED_REASONS, REFUSED_REASONS } from "@/lib/care-labels.ts";
import SignificantChangeToggle from "@/components/significant-change-toggle.tsx";

type Status = "done" | "refused" | "not_needed";

function Choice({ active, onClick, children, className }: { active: boolean; onClick: () => void; children: React.ReactNode; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-lg border px-3 py-3 text-sm cursor-pointer transition-colors",
        active ? "border-primary bg-primary/10 font-medium" : "hover:bg-muted",
        className,
      )}
    >
      {children}
    </button>
  );
}

type Props = {
  open: boolean;
  onClose: () => void;
  task: BoardTask;
  residentName: string;
  date: string;
  shift: Shift;
  initialStatus: Status;
};

/** Detail charting: meal %, refused / not-needed reasons, optional note. */
export default function ChartDialog({ open, onClose, task, residentName, date, shift, initialStatus }: Props) {
  const chart = useMutation(api.careCharting.chart);
  const [status, setStatus] = useState<Status>(initialStatus);
  const [mealPercent, setMealPercent] = useState<number | undefined>(task.chart?.mealPercent ?? undefined);
  const [reason, setReason] = useState("");
  const [other, setOther] = useState("");
  const [note, setNote] = useState(task.chart?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [significant, setSignificant] = useState(false);

  const isMeal = task.type === "meal";
  const reasons = status === "refused" ? REFUSED_REASONS : NOT_NEEDED_REASONS;
  const finalReason = reason === "Other" ? other.trim() : reason;
  const canSave = (status === "done" ? !isMeal || mealPercent !== undefined : !!finalReason) && (!significant || !!note.trim());

  const save = async () => {
    setBusy(true);
    try {
      await chart({
        taskId: task._id, date, shift, status,
        reason: status === "done" ? undefined : finalReason,
        mealPercent: isMeal && status === "done" ? mealPercent : undefined,
        note: note.trim() || undefined,
        significantChange: significant || undefined,
      });
      if (significant) toast.success("Significant change logged", { description: "Family notice is due within 24 hours. A reassessment task was opened." });
      onClose();
    } catch (err) {
      toast.error(err instanceof ConvexError ? (err.data as { message: string }).message : "Couldn't save the chart");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{task.label}</DialogTitle>
          <DialogDescription>{residentName}</DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-3 gap-2">
          <Choice active={status === "done"} onClick={() => setStatus("done")}>Done</Choice>
          <Choice active={status === "refused"} onClick={() => { setStatus("refused"); setReason(""); }}>Refused</Choice>
          <Choice active={status === "not_needed"} onClick={() => { setStatus("not_needed"); setReason(""); }}>Not needed</Choice>
        </div>

        {status === "done" && isMeal && (
          <div className="space-y-2">
            <Label>How much was eaten?</Label>
            <div className="grid grid-cols-5 gap-2">
              {MEAL_PERCENTS.map((p) => (
                <Choice key={p} active={mealPercent === p} onClick={() => setMealPercent(p)} className="px-0 text-base font-semibold">
                  {p}%
                </Choice>
              ))}
            </div>
          </div>
        )}

        {status !== "done" && (
          <div className="space-y-2">
            <Label>Reason</Label>
            <div className="grid grid-cols-2 gap-2">
              {[...reasons, "Other"].map((r) => (
                <Choice key={r} active={reason === r} onClick={() => setReason(r)} className="text-left">{r}</Choice>
              ))}
            </div>
            {reason === "Other" && (
              <Textarea rows={2} value={other} onChange={(e) => setOther(e.target.value)} placeholder="Describe what happened" aria-label="Other reason" />
            )}
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="chart-note">Note <span className="text-muted-foreground font-normal">(optional)</span></Label>
          <Textarea id="chart-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Skin intact, no redness on heels" />
        </div>

        <SignificantChangeToggle checked={significant} onChange={setSignificant} hint="Describe the change in the note above." />

        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={save} disabled={!canSave || busy} className="cursor-pointer">{busy ? "Saving..." : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
