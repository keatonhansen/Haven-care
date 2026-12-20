import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { addDaysLocal, type WaitlistRow } from "../_lib/board.ts";

/** Hold a matching vacant apartment for this person. */
export function OfferDialog({ entry, onClose, onOffered }: { entry: WaitlistRow; onClose: () => void; onOffered: () => void }) {
  const offer = useMutation(api.waitlist.offer);
  const [roomId, setRoomId] = useState<Id<"rooms"> | null>(entry.matchingRooms[0]?._id ?? null);
  const [holdUntil, setHoldUntil] = useState(addDaysLocal(7));
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!roomId) return toast.error("Pick an apartment");
    setBusy(true);
    try {
      await offer({ id: entry._id, roomId, holdUntil });
      toast.success("Offer made. The apartment is on hold.");
      onOffered();
    } catch (e) {
      toast.error(errorText(e, "Couldn't make the offer"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Offer an apartment to {entry.name}</DialogTitle>
          <DialogDescription>Vacant apartments that fit their preferences. The apartment goes on hold until the date you pick.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          {entry.matchingRooms.map((r) => (
            <button
              key={r._id}
              type="button"
              onClick={() => setRoomId(r._id)}
              className={cn("rounded-lg border px-3 py-2 text-sm font-medium tabular-nums cursor-pointer", roomId === r._id ? "bg-primary text-primary-foreground border-primary" : "hover:bg-muted")}
            >
              Apt {r.roomNumber}
            </button>
          ))}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="hu">Hold until</Label>
          <Input id="hu" type="date" value={holdUntil} onChange={(e) => setHoldUntil(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={busy || !roomId}>{busy ? "Saving..." : "Make offer"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const REASONS = ["Moved in elsewhere", "No longer interested", "Care needs changed", "Passed away", "Couldn't reach"];

/** Take someone off the waitlist with a reason kept on record. */
export function RemoveDialog({ entry, onClose }: { entry: WaitlistRow; onClose: () => void }) {
  const remove = useMutation(api.waitlist.remove);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const refundDue = !!entry.depositPaidOn && !entry.depositRefundedOn;

  async function submit() {
    if (!reason.trim()) return toast.error("Give a reason");
    setBusy(true);
    try {
      await remove({ id: entry._id, reason });
      toast.success("Removed from the waitlist");
      onClose();
    } catch (e) {
      toast.error(errorText(e, "Couldn't remove"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remove {entry.name}?</DialogTitle>
          {refundDue && <DialogDescription className="text-amber-700 dark:text-amber-400">They paid a deposit that hasn't been marked refunded.</DialogDescription>}
        </DialogHeader>
        <div className="flex flex-wrap gap-1.5">
          {REASONS.map((r) => (
            <button key={r} type="button" onClick={() => setReason(r)} className={cn("rounded-full border px-3 py-1 text-xs cursor-pointer", reason === r ? "bg-primary text-primary-foreground border-primary" : "hover:bg-muted")}>{r}</button>
          ))}
        </div>
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason" rows={2} />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="destructive" onClick={submit} disabled={busy}>{busy ? "Removing..." : "Remove"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
