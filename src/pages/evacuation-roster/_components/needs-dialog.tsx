import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import { ASSISTANCE, ASSISTANCE_LABELS, NEEDS, NEED_LABELS, NOTES_MAX, type Assistance } from "@/convex/evacuationLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { cn } from "@/lib/utils.ts";
import type { RosterRow } from "../_lib/roster.ts";

type Props = { row: RosterRow | null; onClose: () => void };

/** Mounted fresh per resident (keyed by the caller) so the form starts from their saved values. */
export default function NeedsDialog({ row, onClose }: Props) {
  return (
    <Dialog open={!!row} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        {row && <NeedsForm key={row.leadId} row={row} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function NeedsForm({ row, onClose }: { row: RosterRow; onClose: () => void }) {
  const save = useMutation(api.evacuation.saveProfile);
  const [assistance, setAssistance] = useState<Assistance | null>(row.assistanceSource === "profile" ? row.assistance : null);
  const [needs, setNeeds] = useState<string[]>(row.needs);
  const [notes, setNotes] = useState(row.notes ?? "");
  const [saving, setSaving] = useState(false);

  const toggle = (n: string) => setNeeds((cur) => (cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n]));

  const submit = async () => {
    if (!assistance) return toast.error("Choose how much help they need to get out");
    setSaving(true);
    try {
      await save({ leadId: row.leadId, assistance, needs, notes });
      toast.success(`Saved evacuation needs for ${row.name}`);
      onClose();
    } catch (e) {
      toast.error(errorText(e, "Couldn't save evacuation needs"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Evacuation needs · {row.name}</DialogTitle>
        <DialogDescription>
          {row.unit ? `Unit ${row.unit}` : "No unit on file"}
          {row.assistanceSource === "drill" && " · Last fire drill suggested the help level below"}
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        <div className="space-y-2">
          <Label>Help needed to get out</Label>
          <div className="grid gap-1.5">
            {ASSISTANCE.map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => setAssistance(a)}
                className={cn(
                  "text-left rounded-lg border px-3 py-2 text-sm transition-colors cursor-pointer",
                  assistance === a ? "border-primary bg-primary/10 font-medium" : "hover:bg-muted",
                  !assistance && row.assistance === a && "border-dashed border-primary/60",
                )}
              >
                {ASSISTANCE_LABELS[a]}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-2">
          <Label>Mobility and other needs</Label>
          <div className="flex flex-wrap gap-1.5">
            {NEEDS.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => toggle(n)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs transition-colors cursor-pointer",
                  needs.includes(n) ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
                )}
              >
                {NEED_LABELS[n]}
              </button>
            ))}
          </div>
          {row.mobilityAids && <p className="text-xs text-muted-foreground">Profile says: {row.mobilityAids}</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="evac-notes">Notes for responders</Label>
          <Textarea
            id="evac-notes"
            value={notes}
            maxLength={NOTES_MAX}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Uses portable oxygen tank kept by the bed; sleeps with door locked"
            rows={3}
          />
        </div>
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
        <Button onClick={submit} disabled={saving} className="cursor-pointer">{saving ? "Saving..." : "Save"}</Button>
      </DialogFooter>
    </>
  );
}
