import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { ExternalLink, Syringe } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { doseProblem } from "@/convex/residentVaccineLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import DoseEditor from "@/components/vaccines/dose-editor.tsx";
import { blankDose, toDoseInput, type DoseLine } from "@/lib/vaccine-doses.ts";
import { localToday } from "@/lib/day.ts";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import type { InboxRow, Person } from "../_lib/inbox.ts";

type Props = { row: InboxRow; residents: Person[]; residentId: string | null; onClose: () => void };

const linesFrom = (row: InboxRow): DoseLine[] =>
  (row.vaccines ?? []).map((d) => ({ ...blankDose(d.vaccine, d.date ?? ""), result: d.result ?? "none", product: d.product ?? "", declined: !!d.declined }));

/** Confirms the doses read from a vaccine card or TB result, then saves them to the resident's record. */
export default function VaccineRecordDialog({ row, residents, residentId, onClose }: Props) {
  const record = useMutation(api.residentVaccines.recordFromScan);
  const [leadId, setLeadId] = useState<string | null>(residentId);
  const [lines, setLines] = useState<DoseLine[]>(() => linesFrom(row));
  const [busy, setBusy] = useState(false);
  const today = localToday();
  const problem = !leadId ? "Pick the resident" : lines.length === 0 ? "Add at least one vaccine or test" : lines.map((l) => doseProblem(l, today)).find(Boolean) ?? null;
  const writtenName = row.suggestion?.personName;

  const submit = async () => {
    if (problem || !leadId) return toast.error(problem ?? "Pick the resident");
    setBusy(true);
    try {
      const res = await record({ id: row._id, leadId: leadId as Id<"leads">, doses: lines.map(toDoseInput) });
      toast.success(res.added === 0 ? `Already on ${res.personName}'s record` : `Added ${res.added} vaccine record${res.added === 1 ? "" : "s"} for ${res.personName}`);
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the vaccine record"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Syringe className="size-5 text-primary" />Record vaccines from scan</DialogTitle>
          <DialogDescription className="flex flex-wrap items-center gap-x-2">
            Check each dose against the paper. Doses already on the record are skipped.
            {row.fileUrl && (
              <a href={row.fileUrl} target="_blank" rel="noopener noreferrer" className="inline-flex cursor-pointer items-center gap-1 text-primary hover:underline">
                Open the scan<ExternalLink className="size-3" />
              </a>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="space-y-1.5">
            <Label>Resident</Label>
            <Select value={leadId ?? undefined} onValueChange={setLeadId}>
              <SelectTrigger className={cn("w-full cursor-pointer", !leadId && "text-muted-foreground")}><SelectValue placeholder="Pick a resident" /></SelectTrigger>
              <SelectContent>{residents.map((p) => <SelectItem key={p._id} value={p._id}>{p.name}</SelectItem>)}</SelectContent>
            </Select>
            {!leadId && writtenName && (
              <p className="rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-900">No resident matches "{writtenName}". Pick the right person.</p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label>Doses and tests ({lines.length})</Label>
            <DoseEditor lines={lines} onChange={setLines} />
          </div>
        </div>

        <DialogFooter className="gap-2 sm:items-center">
          {problem && <p className="text-xs text-muted-foreground sm:mr-auto">{problem}</p>}
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={submit} disabled={busy || !!problem} className="cursor-pointer">{busy && <Spinner />}Save to record</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
