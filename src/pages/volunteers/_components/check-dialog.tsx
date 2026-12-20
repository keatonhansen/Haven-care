import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { CHECK_STATUSES, type CheckStatus } from "@/convex/volunteersLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";

const OPTION_LABELS: Record<CheckStatus, string> = {
  not_started: "Not started",
  pending: "In progress",
  cleared: "Cleared",
  failed: "Did not clear",
};

/** A year after the cleared date: the usual renewal cycle. */
const yearAfter = (day: string) => `${Number(day.slice(0, 4)) + 1}${day.slice(4)}`;

export default function CheckDialog({ volunteer, onClose }: { volunteer: Doc<"volunteers">; onClose: () => void }) {
  const save = useMutation(api.volunteers.updateCheck);
  const [status, setStatus] = useState<CheckStatus>(volunteer.checkStatus);
  const [clearedOn, setClearedOn] = useState(volunteer.checkClearedOn ?? todayLocal());
  const [expiresOn, setExpiresOn] = useState(volunteer.checkExpiresOn ?? yearAfter(volunteer.checkClearedOn ?? todayLocal()));
  const [note, setNote] = useState(volunteer.checkNote ?? "");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      const cleared = status === "cleared";
      await save({ id: volunteer._id, status, clearedOn: cleared ? clearedOn : undefined, expiresOn: cleared && expiresOn ? expiresOn : undefined, note });
      toast.success("Background check updated");
      onClose();
    } catch (e) {
      toast.error(errorText(e, "Couldn't save the check"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Background check</DialogTitle>
          <DialogDescription>{volunteer.name} can only be made active with a cleared check that hasn't expired.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Status</Label>
            <Select value={status} onValueChange={(v) => setStatus(v as CheckStatus)}>
              <SelectTrigger className="cursor-pointer"><SelectValue /></SelectTrigger>
              <SelectContent>{CHECK_STATUSES.map((s) => <SelectItem key={s} value={s}>{OPTION_LABELS[s]}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {status === "cleared" && (
            <div className="grid gap-4 grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="cleared">Cleared on</Label>
                <Input id="cleared" type="date" value={clearedOn} max={todayLocal()} onChange={(e) => { setClearedOn(e.target.value); if (e.target.value) setExpiresOn(yearAfter(e.target.value)); }} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="expires">Expires on</Label>
                <Input id="expires" type="date" value={expiresOn} min={clearedOn} onChange={(e) => setExpiresOn(e.target.value)} />
              </div>
            </div>
          )}
          {status === "failed" && <p className="text-sm text-amber-700 dark:text-amber-400">If they're active, they'll be moved to inactive.</p>}
          <div className="space-y-1.5">
            <Label htmlFor="cnote">Note</Label>
            <Textarea id="cnote" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Utah BCI check, reference #12345" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={submit} disabled={busy || (status === "cleared" && !clearedOn)} className="cursor-pointer">{busy && <Spinner />}Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
