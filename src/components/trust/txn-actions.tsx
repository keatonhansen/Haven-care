import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { money } from "@/convex/trustLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

/** Second staff signature on a cash withdrawal. Hidden for the person who recorded it. */
export function CosignButton({ txnId, recordedBy, myId }: { txnId: Id<"trust_transactions">; recordedBy: Id<"users">; myId: Id<"users"> }) {
  const cosign = useMutation(api.trust.cosign);
  const [busy, setBusy] = useState(false);
  if (recordedBy === myId) return <span className="text-xs text-muted-foreground">Needs another staff member</span>;
  const go = async () => {
    setBusy(true);
    try {
      await cosign({ txnId });
      toast.success("Co-signed and posted");
    } catch (err) {
      toast.error(errorText(err, "Couldn't co-sign"));
    } finally {
      setBusy(false);
    }
  };
  return <Button size="sm" onClick={go} disabled={busy} className="cursor-pointer">{busy && <Spinner />}Co-sign</Button>;
}

export function VoidDialog({ txnId, amountCents, onClose }: { txnId: Id<"trust_transactions">; amountCents: number; onClose: () => void }) {
  const voidTxn = useMutation(api.trust.voidTxn);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      await voidTxn({ txnId, reason });
      toast.success("Entry voided");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't void"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Void {money(amountCents)} entry</DialogTitle>
          <DialogDescription>The entry stays on the ledger, crossed out, with your reason. Its amount comes back out of the balance.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="void-reason">Reason</Label>
          <Textarea id="void-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Entered twice by mistake" />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button variant="destructive" disabled={!reason.trim() || busy} onClick={go} className="cursor-pointer">{busy && <Spinner />}Void entry</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
