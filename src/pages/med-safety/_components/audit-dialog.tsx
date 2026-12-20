import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import { monthLabel } from "../_lib/month.ts";

/** Two people review last month's destruction entries and the waste storage area, then both sign. */
export default function AuditDialog({ locationId, month, entries, onClose }: {
  locationId: Id<"locations">; month: string; entries: number; onClose: () => void;
}) {
  const record = useMutation(api.medWaste.recordAudit);
  const [second, setSecond] = useState("");
  const [allComplete, setAllComplete] = useState(true);
  const [storageSecure, setStorageSecure] = useState(true);
  const [findings, setFindings] = useState("");
  const [busy, setBusy] = useState(false);
  const needsFindings = (!allComplete || !storageSecure) && !findings.trim();

  const save = async () => {
    setBusy(true);
    try {
      await record({ locationId, month, auditedOn: todayLocal(), secondAuditorName: second, allComplete, storageSecure, findings: findings || undefined });
      toast.success(`${monthLabel(month)} audit signed`);
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the audit"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{monthLabel(month)} destruction audit</DialogTitle>
          <DialogDescription>Review all {entries} entr{entries === 1 ? "y" : "ies"} with a second person, then check the disposal bins and sharps containers.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className="flex items-start gap-2 text-sm cursor-pointer">
            <Checkbox checked={allComplete} onCheckedChange={(c) => setAllComplete(c === true)} className="mt-0.5" />
            Every entry has the medication, quantity, reason and both signatures
          </label>
          <label className="flex items-start gap-2 text-sm cursor-pointer">
            <Checkbox checked={storageSecure} onCheckedChange={(c) => setStorageSecure(c === true)} className="mt-0.5" />
            Disposal bins and sharps containers are locked, labeled and not overfilled
          </label>
          <div className="space-y-1.5">
            <Label htmlFor="au-second">Second auditor</Label>
            <Input id="au-second" value={second} onChange={(e) => setSecond(e.target.value)} placeholder="Full name" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="au-find">Findings and fixes</Label>
            <Textarea id="au-find" rows={2} value={findings} onChange={(e) => setFindings(e.target.value)} placeholder={needsFindings ? "Required: what was wrong and how it was fixed" : "Optional"} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy} className="cursor-pointer">Cancel</Button>
          <Button onClick={save} disabled={busy || !second.trim() || needsFindings} className="cursor-pointer">{busy && <Spinner />}Sign audit</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
