import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { PackageOpen, RefreshCcw } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { cn } from "@/lib/utils.ts";
import { REFILL_THRESHOLD, errorMessage } from "@/lib/physician-orders.ts";

type Props = {
  medicationId: Id<"medications">;
  medName: string;
  dosesRemaining?: number;
  refillPending: boolean;
};

/** Doses-left pill on the Med Pass. Click to correct the count after a manual count. */
export default function SupplyBadge({ medicationId, medName, dosesRemaining, refillPending }: Props) {
  const setDoses = useMutation(api.refills.setDosesRemaining);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const tracked = dosesRemaining !== undefined;
  const low = tracked && dosesRemaining <= REFILL_THRESHOLD;
  const num = value.trim() ? Number(value) : null;
  const invalid = num !== null && (!Number.isInteger(num) || num < 0);

  const openDialog = () => { setValue(tracked ? String(dosesRemaining) : ""); setOpen(true); };

  const save = async (next: number | null) => {
    try {
      await setDoses({ medicationId, dosesRemaining: next });
      toast.success(next === null ? "Supply tracking turned off" : "Supply count updated");
      setOpen(false);
    } catch (err) {
      toast.error(errorMessage(err, "Could not update count"));
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={openDialog}
        title={tracked ? "Update doses on hand" : "Track supply"}
        className={cn(
          "inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium cursor-pointer transition-colors",
          !tracked && "text-muted-foreground hover:bg-muted",
          tracked && !low && "bg-muted text-muted-foreground hover:bg-accent",
          low && "bg-amber-100 text-amber-800 hover:bg-amber-200 dark:bg-amber-950 dark:text-amber-300",
        )}
      >
        {refillPending ? <RefreshCcw className="w-3 h-3" /> : <PackageOpen className="w-3 h-3" />}
        {tracked ? `${dosesRemaining} left` : "Track supply"}
        {refillPending && <span className="hidden sm:inline">· refill requested</span>}
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Doses on hand</DialogTitle>
            <DialogDescription>
              {medName}. The count goes down by one each time a dose is marked Given. At {REFILL_THRESHOLD} left, a refill request is sent to the physician.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>Doses remaining</Label>
            <Input type="number" min={0} placeholder="30" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
            {invalid && <p className="text-xs text-destructive">Enter a whole number.</p>}
          </div>
          <DialogFooter className="gap-2">
            {tracked && <Button variant="ghost" onClick={() => save(null)}>Stop Tracking</Button>}
            <Button onClick={() => num !== null && save(num)} disabled={num === null || invalid}>Save Count</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
