import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import { FileWarning } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

export type MedErrorTarget = {
  leadId: Id<"leads">;
  medicationId: Id<"medications">;
  residentName: string;
  medLabel: string;
  date: string;
  timeWindow: string;
};

const SEVERITIES = { low: "Low · no harm", moderate: "Moderate · monitoring needed", high: "High · treatment needed", critical: "Critical" } as const;
type Severity = keyof typeof SEVERITIES;

/** One-click medication error: files a pre-filled incident, tells the RN and logs it for QA. */
export default function MedErrorDialog({ target, onClose }: { target: MedErrorTarget; onClose: () => void }) {
  const report = useMutation(api.medAssist.reportMedError);
  const [description, setDescription] = useState("");
  const [severity, setSeverity] = useState<Severity>("low");
  const [busy, setBusy] = useState(false);
  const [filedId, setFiledId] = useState<Id<"incidents"> | null>(null);

  const save = async () => {
    setBusy(true);
    try {
      setFiledId(await report({ leadId: target.leadId, medicationId: target.medicationId, date: target.date, timeWindow: target.timeWindow, description, severity }));
      toast.success("Medication error reported. The nurse has been notified.");
    } catch (err) {
      toast.error(errorText(err, "Couldn't report the error"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><FileWarning className="size-4 text-primary" />Report medication error</DialogTitle>
          <DialogDescription>{target.residentName} · {target.medLabel} · {target.timeWindow} dose</DialogDescription>
        </DialogHeader>
        {filedId ? (
          <div className="space-y-3 text-sm">
            <p>Filed as an open incident. The nurse was notified and it counts in this quarter's Quality Assurance review.</p>
            <DialogFooter>
              <Button variant="ghost" onClick={onClose} className="cursor-pointer">Close</Button>
              <Button asChild className="cursor-pointer"><Link to={`/incidents?open=${filedId}`}>Open the incident</Link></Button>
            </DialogFooter>
          </div>
        ) : (
          <>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="me-what">What happened?</Label>
                <Textarea id="me-what" rows={3} value={description} onChange={(e) => setDescription(e.target.value)}
                  placeholder="Wrong time: given at 11:40 instead of 8:00. Resident monitored, no change." />
              </div>
              <div className="space-y-1.5">
                <Label>Severity</Label>
                <Select value={severity} onValueChange={(v) => setSeverity(v as Severity)}>
                  <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
                  <SelectContent>{(Object.keys(SEVERITIES) as Severity[]).map((s) => <SelectItem key={s} value={s}>{SEVERITIES[s]}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={onClose} disabled={busy} className="cursor-pointer">Cancel</Button>
              <Button onClick={save} disabled={busy || !description.trim()} className="cursor-pointer">{busy && <Spinner />}Report error</Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
