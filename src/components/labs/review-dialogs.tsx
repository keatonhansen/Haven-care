import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import { LIMITS, abnormalSummary } from "@/convex/labsLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import type { Lab } from "./lab-lib.ts";

/** A nurse signs off an abnormal result and notes the follow-up. */
export function ReviewDialog({ lab, onClose }: { lab: Lab; onClose: () => void }) {
  const review = useMutation(api.labs.review);
  const [note, setNote] = useState("");
  const [providerNotified, setProviderNotified] = useState(true);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    setSaving(true);
    try {
      await review({ id: lab._id, note, providerNotified });
      toast.success("Review saved");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the review"));
    } finally {
      setSaving(false);
    }
  };

  const summary = abnormalSummary(lab.components);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Review abnormal result</DialogTitle>
          <DialogDescription>{lab.residentName ? `${lab.residentName} · ` : ""}{lab.testName}{summary ? `: ${summary}` : ""}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>What was done</Label>
            <Textarea value={note} maxLength={LIMITS.reviewNote} rows={3} onChange={(e) => setNote(e.target.value)}
              placeholder="Faxed to Dr. Lee 2pm. New order: recheck BMP in 1 week. Family updated." />
          </div>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <Checkbox checked={providerNotified} onCheckedChange={(c) => setProviderNotified(c === true)} />
            The ordering provider was told about this result
          </label>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={submit} disabled={saving || !note.trim()} className="cursor-pointer">{saving ? "Saving..." : "Mark reviewed"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CancelLabDialog({ lab, onClose }: { lab: Lab; onClose: () => void }) {
  const cancel = useMutation(api.labs.cancel);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    setSaving(true);
    try {
      await cancel({ id: lab._id, reason });
      toast.success("Lab cancelled");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't cancel the lab"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cancel {lab.testName}?</DialogTitle>
          <DialogDescription>It stays on the resident's record as cancelled.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label>Reason</Label>
          <Input value={reason} maxLength={LIMITS.cancelReason} onChange={(e) => setReason(e.target.value)} placeholder="Provider discontinued" />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Keep it</Button>
          <Button variant="destructive" onClick={submit} disabled={saving || !reason.trim()} className="cursor-pointer">{saving ? "Saving..." : "Cancel lab"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
