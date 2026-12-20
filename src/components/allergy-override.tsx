import { useState, type ReactNode } from "react";
import { ConvexError } from "convex/values";
import { toast } from "sonner";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

/** Must match MIN_OVERRIDE_REASON in convex/medRules.ts */
const MIN_REASON = 10;

type Pending = {
  message: string;
  run: (reason: string) => Promise<void>;
  onDone: () => void;
};

/** The server's allergy block (bake-off rule 2.6), or null for any other error. */
export function allergyBlock(err: unknown): string | null {
  if (!(err instanceof ConvexError)) return null;
  const data = err.data as { code?: string; message?: string } | undefined;
  return data?.code === "ALLERGY_MATCH" ? data.message ?? "This drug matches a listed allergy." : null;
}

/**
 * Wraps a save that may hit the allergy block. `run(undefined)` is tried first; on ALLERGY_MATCH a dialog
 * asks a nurse/admin for a reason and calls `run(reason)`. Any other error is rethrown to the caller.
 * The server decides who may override and logs it; this only collects the reason.
 */
export function useAllergyOverride(): {
  guard: (run: (reason?: string) => Promise<void>, onDone: () => void) => Promise<void>;
  dialog: ReactNode;
} {
  const [pending, setPending] = useState<Pending | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const guard = async (run: (reason?: string) => Promise<void>, onDone: () => void) => {
    try {
      await run(undefined);
      onDone();
    } catch (err) {
      const message = allergyBlock(err);
      if (!message) throw err;
      setReason("");
      setPending({ message, run, onDone });
    }
  };

  const confirm = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      await pending.run(reason.trim());
      const done = pending.onDone;
      setPending(null);
      done();
    } catch (err) {
      toast.error(errorText(err, "Could not save the override"));
    } finally {
      setBusy(false);
    }
  };

  const dialog = (
    <Dialog open={!!pending} onOpenChange={(o) => !o && !busy && setPending(null)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="w-4 h-4" />Allergy warning
          </DialogTitle>
          <DialogDescription>{pending?.message}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="allergy-override-reason">Override reason (nurse or administrator) *</Label>
          <Textarea
            id="allergy-override-reason"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Prescriber confirmed the reaction was intolerance, not allergy"
          />
          <p className="text-xs text-muted-foreground">The override and your reason are saved to the audit log.</p>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={() => setPending(null)} disabled={busy}>Cancel</Button>
          <Button variant="destructive" onClick={confirm} disabled={busy || reason.trim().length < MIN_REASON}>
            {busy ? "Saving..." : "Override and save"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );

  return { guard, dialog };
}
