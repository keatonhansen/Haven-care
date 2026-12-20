import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { RETURN_CHECKS, RETURN_CHECK_LABELS, validateEnd, type ReturnCheck } from "@/convex/residentLeavesLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText, fromLocalInput } from "@/pages/time-clock/_lib/format.ts";
import { nowLocalInput } from "../_lib/format.ts";

type Row = Doc<"resident_leaves">;

/** Records that the resident is back, or that the stay ended without a return. */
export function EndDialog({ row, mode, onClose }: { row: Row; mode: "returned" | "closed"; onClose: () => void }) {
  const markReturned = useMutation(api.residentLeaves.markReturned);
  const close = useMutation(api.residentLeaves.closeWithoutReturn);
  const [when, setWhen] = useState(nowLocalInput);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const iso = fromLocalInput(when) ?? "";
  const problem = validateEnd(row.outAt, iso, new Date().toISOString()) ?? (mode === "closed" && !note.trim() ? "Say what happened" : null);
  const first = row.residentName.split(" ")[0];

  const save = async () => {
    if (problem) return;
    setBusy(true);
    try {
      if (mode === "returned") {
        await markReturned({ leaveId: row._id, returnedAt: iso });
        toast.success(`${first} is back. Complete the return checklist.`);
      } else {
        await close({ leaveId: row._id, endedAt: iso, outcomeNote: note });
        toast.success("Stay closed");
      }
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save"));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{mode === "returned" ? `${first} is back` : "Close without return"}</DialogTitle>
          {mode === "closed" && (
            <DialogDescription>Use this when the resident won't come back, for example a move to skilled nursing or a death. Start the move-out from the pipeline as usual.</DialogDescription>
          )}
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="lv-end">{mode === "returned" ? "Returned to the building" : "Stay ended"}</Label>
            <Input id="lv-end" type="datetime-local" value={when} max={nowLocalInput()} onChange={(e) => setWhen(e.target.value)} />
          </div>
          {mode === "closed" && (
            <div className="space-y-1.5">
              <Label htmlFor="lv-outcome">What happened</Label>
              <Textarea id="lv-outcome" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Discharged to Sunrise Skilled Nursing for long-term care" />
            </div>
          )}
          {problem && <p className="text-xs text-muted-foreground">{problem}</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={save} disabled={!!problem || busy} className="cursor-pointer">{busy && <Spinner />}Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Re-assessment, med reconciliation and family call after a resident comes back. */
export function ChecklistDialog({ row, onClose }: { row: Row; onClose: () => void }) {
  const save = useMutation(api.residentLeaves.saveChecklist);
  const [checks, setChecks] = useState<Record<ReturnCheck, boolean>>({
    reassessed: row.reassessed ?? false,
    medsReconciled: row.medsReconciled ?? false,
    familyNotifiedOnReturn: row.familyNotifiedOnReturn ?? false,
  });
  const [notes, setNotes] = useState(row.returnNotes ?? "");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      await save({ leaveId: row._id, ...checks, returnNotes: notes || undefined });
      toast.success(RETURN_CHECKS.every((c) => checks[c]) ? "Return checklist complete" : "Checklist saved");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the checklist"));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Return checklist: {row.residentName}</DialogTitle>
          <DialogDescription>Finish these after every hospital stay or leave, before the next med pass if you can.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {RETURN_CHECKS.map((c) => (
            <label key={c} className="flex items-start gap-3 rounded-lg border p-3 cursor-pointer hover:bg-accent/40">
              <Checkbox checked={checks[c]} onCheckedChange={(v) => setChecks((s) => ({ ...s, [c]: v === true }))} className="mt-0.5" />
              <span className="text-sm">
                <span className="font-medium">{RETURN_CHECK_LABELS[c]}</span>
                <span className="block text-xs text-muted-foreground">
                  {c === "reassessed" && "Check condition, skin, falls risk and whether the service plan needs to change."}
                  {c === "medsReconciled" && "Compare discharge orders with the eMAR. Stop, change or add medications."}
                  {c === "familyNotifiedOnReturn" && "Let the responsible party know they're home and any changes."}
                </span>
              </span>
            </label>
          ))}
          <div className="space-y-1.5">
            <Label htmlFor="lv-return-notes">Notes</Label>
            <Textarea id="lv-return-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="New order for Lasix 20 mg daily; follow-up with cardiology in 2 weeks" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={submit} disabled={busy} className="cursor-pointer">{busy && <Spinner />}Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
