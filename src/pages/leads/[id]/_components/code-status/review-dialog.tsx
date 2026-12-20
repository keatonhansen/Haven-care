import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { CODE_STATUSES, CODE_STATUS_LABELS, LIMITS, addMonths } from "@/convex/codeStatusLogic.ts";
import type { CodeStatus, StoredDirective } from "@/convex/codeStatusLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { localToday } from "@/lib/day.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

const REVIEW_PRESETS = [
  { months: 3, label: "3 months" },
  { months: 6, label: "6 months" },
  { months: 12, label: "12 months" },
] as const;

type Props = {
  leadId: Id<"leads">;
  current: StoredDirective | null;
  currentNotes: string | null;
  onClose: () => void;
};

/** Confirm or change code status. Either way it records who checked it, with whom, and when to check again. */
export default function ReviewDialog({ leadId, current, currentNotes, onClose }: Props) {
  const review = useMutation(api.codeStatus.review);
  const today = localToday();
  const [status, setStatus] = useState<CodeStatus | "">(current && current !== "unknown" ? current : "");
  const [notes, setNotes] = useState(currentNotes ?? "");
  const [confirmedWith, setConfirmedWith] = useState("");
  const [nextReviewOn, setNextReviewOn] = useState(addMonths(today, 12));
  const [saving, setSaving] = useState(false);

  const changing = !!status && status !== current;

  const submit = async () => {
    if (!status) return toast.error("Pick a code status");
    setSaving(true);
    try {
      await review({ leadId, status, notes: notes || undefined, confirmedWith: confirmedWith || undefined, nextReviewOn, today });
      toast.success(changing ? "Code status updated" : "Code status confirmed");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the code status"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{current && current !== "unknown" ? "Review code status" : "Record code status"}</DialogTitle>
          <DialogDescription>Confirm what the resident (or their decision-maker) wants if their heart or breathing stops.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Code status</Label>
            <Select value={status} onValueChange={(v) => setStatus(v as CodeStatus)}>
              <SelectTrigger className="cursor-pointer"><SelectValue placeholder="Pick one" /></SelectTrigger>
              <SelectContent>
                {CODE_STATUSES.map((s) => <SelectItem key={s} value={s}>{CODE_STATUS_LABELS[s]}</SelectItem>)}
              </SelectContent>
            </Select>
            {changing && current && current !== "unknown" && (
              <p className="text-xs text-amber-700 dark:text-amber-300">
                Changing from {CODE_STATUS_LABELS[current]}. Make sure a signed form backs this up.
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label>Confirmed with</Label>
            <Input value={confirmedWith} maxLength={LIMITS.confirmedWith} onChange={(e) => setConfirmedWith(e.target.value)} placeholder="Resident, and daughter Mary Smith (POA)" />
          </div>
          <div className="space-y-1.5">
            <Label>Details staff should know</Label>
            <Textarea value={notes} maxLength={LIMITS.notes} rows={2} onChange={(e) => setNotes(e.target.value)} placeholder="OK to hospitalize. No feeding tube." />
          </div>
          <div className="space-y-1.5">
            <Label>Next review</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Input type="date" value={nextReviewOn} min={today} onChange={(e) => setNextReviewOn(e.target.value)} className="w-44" />
              {REVIEW_PRESETS.map((p) => (
                <Button key={p.months} type="button" size="sm" variant="ghost" className="cursor-pointer" onClick={() => setNextReviewOn(addMonths(today, p.months))}>
                  {p.label}
                </Button>
              ))}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={submit} disabled={saving || !status} className="cursor-pointer">
            {saving ? "Saving..." : changing ? "Save change" : "Confirm"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
