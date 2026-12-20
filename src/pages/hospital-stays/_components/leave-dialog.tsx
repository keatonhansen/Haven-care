import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { LEAVE_KINDS, LEAVE_LABELS, validateLeave, type LeaveKind } from "@/convex/residentLeavesLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText, fromLocalInput, toLocalInput } from "@/pages/time-clock/_lib/format.ts";
import { nowLocalInput } from "../_lib/format.ts";

type Form = { leadId: string; kind: LeaveKind; reason: string; destination: string; outAt: string; expectedReturn: string };

const REASON_PLACEHOLDER: Record<LeaveKind, string> = {
  hospital: "Fall with hip pain, sent by ambulance",
  er: "Chest pain, evaluated and expected back tonight",
  rehab: "Short-term rehab after hip surgery",
  leave: "Family visit for the holidays",
};

const DESTINATION_LABEL: Record<LeaveKind, string> = {
  hospital: "Hospital", er: "Hospital", rehab: "Facility", leave: "Staying with",
};

/** Mark a resident out (hospital, ER, rehab or leave), or edit an existing entry. */
export default function LeaveDialog({
  locationId, existing, onClose,
}: { locationId: Id<"locations">; existing?: Doc<"resident_leaves">; onClose: () => void }) {
  const residents = useQuery(api.residentLeaves.residentOptions, existing ? "skip" : { locationId });
  const create = useMutation(api.residentLeaves.create);
  const update = useMutation(api.residentLeaves.update);
  const [form, setForm] = useState<Form>(() => ({
    leadId: existing?.leadId ?? "",
    kind: existing?.kind ?? "hospital",
    reason: existing?.reason ?? "",
    destination: existing?.destination ?? "",
    outAt: existing ? toLocalInput(existing.outAt) : nowLocalInput(),
    expectedReturn: existing?.expectedReturn ?? "",
  }));
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));

  const outAtIso = fromLocalInput(form.outAt) ?? "";
  const detail = {
    kind: form.kind,
    reason: form.reason,
    destination: form.destination || undefined,
    outAt: outAtIso,
    expectedReturn: form.expectedReturn || undefined,
  };
  const problem = !existing && !form.leadId ? "Choose a resident" : validateLeave(detail, new Date().toISOString());

  const pickResident = (id: string) => {
    const r = residents?.find((x) => x._id === id);
    // Prefill the resident's preferred hospital from their face sheet
    setForm((f) => ({ ...f, leadId: id, destination: f.destination || (f.kind !== "leave" ? r?.hospitalPreference ?? "" : "") }));
  };

  const save = async () => {
    if (problem) return;
    setBusy(true);
    try {
      if (existing) {
        await update({ ...detail, leaveId: existing._id });
        toast.success("Updated");
      } else {
        await create({ ...detail, locationId, leadId: form.leadId as Id<"leads"> });
        toast.success("Resident marked out");
      }
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save"));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{existing ? `Edit ${existing.residentName}'s time away` : "Mark a resident out"}</DialogTitle>
          <DialogDescription>
            While they're out, they show as away on apartments, med pass and care charting, and missed doses and care aren't flagged.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {existing ? (
            <p className="text-sm"><span className="text-muted-foreground">Resident:</span> <span className="font-medium">{existing.residentName}</span></p>
          ) : (
            <div className="space-y-1.5">
              <Label>Resident</Label>
              <Select value={form.leadId || undefined} onValueChange={pickResident}>
                <SelectTrigger className="w-full cursor-pointer">
                  <SelectValue placeholder={residents === undefined ? "Loading residents..." : "Choose a resident"} />
                </SelectTrigger>
                <SelectContent>
                  {residents?.map((r) => (
                    <SelectItem key={r._id} value={r._id} disabled={r.isOut}>
                      {r.name}{r.unitNumber ? ` · Apt ${r.unitNumber}` : ""}{r.isOut ? " (already out)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {residents?.length === 0 && <p className="text-xs text-muted-foreground">No moved-in residents at this community.</p>}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            {LEAVE_KINDS.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => set("kind", k)}
                className={cn(
                  "rounded-lg border px-3 py-2 text-sm font-medium cursor-pointer transition-colors text-left",
                  form.kind === k ? "border-primary bg-primary/10 text-primary" : "hover:bg-accent/50",
                )}
              >
                {LEAVE_LABELS[k]}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="lv-reason">Reason</Label>
            <Textarea id="lv-reason" rows={2} value={form.reason} onChange={(e) => set("reason", e.target.value)} placeholder={REASON_PLACEHOLDER[form.kind]} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="lv-dest">{DESTINATION_LABEL[form.kind]}</Label>
            <Input
              id="lv-dest" value={form.destination} onChange={(e) => set("destination", e.target.value)}
              placeholder={form.kind === "leave" ? "Daughter, Susan Miller" : "St. Mark's Hospital"}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="lv-out">Left the building</Label>
              <Input id="lv-out" type="datetime-local" value={form.outAt} max={nowLocalInput()} onChange={(e) => set("outAt", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lv-back">Expected back</Label>
              <Input id="lv-back" type="date" value={form.expectedReturn} onChange={(e) => set("expectedReturn", e.target.value)} />
            </div>
          </div>
        </div>

        <DialogFooter className="items-center gap-2">
          {problem && <p className="text-xs text-muted-foreground sm:mr-auto">{problem}</p>}
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={save} disabled={!!problem || busy} className="cursor-pointer">{busy && <Spinner />}{existing ? "Save" : "Mark out"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
