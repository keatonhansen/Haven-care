import { useState } from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Label } from "@/components/ui/label.tsx";
import { cn } from "@/lib/utils.ts";
import { SKIP_REASONS } from "../_lib/housekeeping.ts";

type Props = {
  open: boolean;
  onClose: () => void;
  leadId: Id<"leads">;
  date: string;
  kind: "cleaning" | "laundry";
  residentName: string;
};

export default function SkipDialog({ open, onClose, leadId, date, kind, residentName }: Props) {
  const markTask = useMutation(api.housekeeping.markTask);
  const [reason, setReason] = useState<string>("");
  const [other, setOther] = useState("");
  const [busy, setBusy] = useState(false);
  const finalReason = reason === "Other" ? other.trim() : reason;

  const close = () => {
    setReason("");
    setOther("");
    onClose();
  };

  const submit = async () => {
    setBusy(true);
    try {
      await markTask({ leadId, date, kind, status: "skipped", skipReason: finalReason });
      toast.success("Marked as skipped");
      close();
    } catch (err) {
      toast.error(err instanceof ConvexError ? (err.data as { message: string }).message : "Couldn't save");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Skip {kind === "cleaning" ? "cleaning" : "laundry"}</DialogTitle>
          <DialogDescription>Why couldn't you finish {residentName}'s {kind === "cleaning" ? "room" : "laundry"} today?</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2">
          {[...SKIP_REASONS, "Other"].map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setReason(r)}
              className={cn(
                "rounded-lg border px-3 py-3 text-sm text-left cursor-pointer transition-colors",
                reason === r ? "border-primary bg-primary/10 font-medium" : "hover:bg-muted",
              )}
            >
              {r}
            </button>
          ))}
        </div>
        {reason === "Other" && (
          <div className="space-y-1.5">
            <Label htmlFor="skip-other">Reason</Label>
            <Textarea id="skip-other" rows={2} value={other} onChange={(e) => setOther(e.target.value)} placeholder="Room is being painted" />
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={close} className="cursor-pointer">Cancel</Button>
          <Button onClick={submit} disabled={!finalReason || busy} className="cursor-pointer">
            {busy ? "Saving..." : "Mark skipped"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
