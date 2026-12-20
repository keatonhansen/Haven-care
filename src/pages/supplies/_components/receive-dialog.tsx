import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { SupplyRow } from "@/convex/supplies.ts";
import { parseQuantity } from "@/convex/supplyLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { errorText } from "../_lib/errors.ts";

/** Log a delivery: adds to on-hand without a full recount. */
export default function ReceiveDialog({ item, onClose }: { item: SupplyRow; onClose: () => void }) {
  const receive = useMutation(api.supplies.receive);
  const [qty, setQty] = useState(item.suggested > 0 ? String(item.suggested) : "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const quantity = parseQuantity(qty);
    if (!quantity) return toast.error("Enter how many arrived");
    setBusy(true);
    try {
      const { onHand } = await receive({ itemId: item._id, quantity, note: note || undefined });
      toast.success(`${item.name}: now ${onHand} ${item.unit}`);
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't log the delivery"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader><DialogTitle>Receive {item.name}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="r-qty">How many {item.unit} arrived?</Label>
            <Input id="r-qty" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} className="h-12 text-lg" autoFocus />
            <p className="text-xs text-muted-foreground">On hand now: {item.onHand}</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="r-note">Note</Label>
            <Input id="r-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="PO 1042, 1 case damaged" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={submit} disabled={busy} className="cursor-pointer">{busy && <Spinner />}Add to stock</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
