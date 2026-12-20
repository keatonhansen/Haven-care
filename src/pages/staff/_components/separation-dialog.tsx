import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { RETENTION_YEARS, SEPARATION_REASONS, retentionUntil } from "@/convex/staffSeparationLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import { dateLabel } from "@/pages/training/_lib/status.ts";

/** Records the last day worked and reason for leaving, then deactivates the account. */
export default function SeparationDialog({ user, onClose }: { user: Doc<"users">; onClose: () => void }) {
  const separate = useMutation(api.staffSeparation.separate);
  const [date, setDate] = useState(todayLocal());
  const [reason, setReason] = useState<string>("resigned");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      await separate({ userId: user._id, terminationDate: date, reason, details: details || undefined });
      toast.success(`${user.name ?? "Staff member"} marked as separated`);
      onClose();
    } catch (e) {
      toast.error(errorText(e, "Couldn't save"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>End employment for {user.name ?? "staff member"}</DialogTitle>
          <DialogDescription>
            Their account is deactivated. The last day and reason stay on the personnel file for {RETENTION_YEARS} years (R432-270-20).
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="sep-date">Last day worked</Label>
            <Input id="sep-date" type="date" value={date} min={user.hireDate?.slice(0, 10)} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Reason for leaving</Label>
            <Select value={reason} onValueChange={setReason}>
              <SelectTrigger className="cursor-pointer"><SelectValue /></SelectTrigger>
              <SelectContent>{SEPARATION_REASONS.map((r) => <SelectItem key={r.key} value={r.key}>{r.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sep-details">Details{reason === "other" ? "" : " (optional)"}</Label>
            <Textarea id="sep-details" rows={2} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="e.g. Moved out of state, two weeks notice given" />
          </div>
          {/^\d{4}-\d{2}-\d{2}$/.test(date) && (
            <p className="text-xs text-muted-foreground">Keep their personnel file until {dateLabel(retentionUntil(date))}.</p>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button variant="destructive" onClick={save} disabled={busy} className="cursor-pointer">{busy && <Spinner />}End employment</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
