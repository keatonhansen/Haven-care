import { useState } from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { validateSignOff, type LogStatus, type Period } from "@/convex/complianceChecklistLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";

export function errorText(err: unknown, fallback: string): string {
  return err instanceof ConvexError && typeof err.data?.message === "string" ? err.data.message : fallback;
}

export type SignOffTarget = {
  itemId: Id<"compliance_items">;
  title: string;
  detail?: string;
  which: "current" | "previous";
  period: Period;
  status: LogStatus;
};

/** Confirm a sign-off. Exceptions need a note explaining what happened. */
export default function SignOffDialog({ target, today, onClose }: { target: SignOffTarget; today: string; onClose: () => void }) {
  const signOff = useMutation(api.complianceChecklist.signOff);
  const [status, setStatus] = useState<LogStatus>(target.status);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const problem = validateSignOff(status, notes);

  const save = async () => {
    if (problem) return;
    setBusy(true);
    try {
      await signOff({ itemId: target.itemId, today, which: target.which, status, notes: notes.trim() || undefined });
      toast.success(status === "complete" ? "Marked complete" : "Exception logged");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save. Please try again."));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="pr-6">{target.title}</DialogTitle>
          <DialogDescription>
            {target.which === "previous" ? "Late sign-off for " : ""}{target.period.label}
          </DialogDescription>
        </DialogHeader>
        {target.detail && <p className="text-sm text-muted-foreground">{target.detail}</p>}
        <div className="grid grid-cols-2 gap-2">
          {(["complete", "exception"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatus(s)}
              className={cn(
                "rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer",
                status === s
                  ? s === "complete"
                    ? "border-emerald-500 bg-emerald-50 text-emerald-800"
                    : "border-amber-500 bg-amber-50 text-amber-800"
                  : "hover:bg-muted",
              )}
            >
              {s === "complete" ? "Complete" : "Exception"}
            </button>
          ))}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="signoff-notes">{status === "exception" ? "What went wrong and what was done" : "Notes (optional)"}</Label>
          <Textarea
            id="signoff-notes"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={status === "exception" ? "Two caregivers arrived without badges. Spare badges issued." : "Med fridge at 39 °F."}
          />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={save} disabled={busy || !!problem} className="cursor-pointer">
            {busy && <Spinner />}Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
