import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { LIMITS } from "@/convex/packageLogLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

/** Records that an item went back to the sender, with the reason. */
export default function ReturnDialog({ id, title, onClose }: { id: Id<"package_logs">; title: string; onClose: () => void }) {
  const markReturned = useMutation(api.packageLog.markReturned);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!note.trim()) return setError("Say why it was sent back");
    setBusy(true);
    try {
      await markReturned({ id, note: note.trim() });
      toast.success("Marked as returned to sender");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't update the item"));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Return to sender</DialogTitle>
          <DialogDescription>{title}</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="return-note">Reason</Label>
            <Textarea id="return-note" rows={2} autoFocus maxLength={LIMITS.note} value={note} onChange={(e) => { setNote(e.target.value); setError(null); }} placeholder="Refused by resident, wrong address" />
            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
            <Button type="submit" disabled={busy} className="cursor-pointer">{busy && <Spinner />}Mark returned</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
