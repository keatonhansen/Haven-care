import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { DESTRUCTION_REASONS, METHODS, type DestructionMethod, type DestructionReason } from "@/convex/medWasteLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";

/** Records one witnessed destruction. The signed-in person is the one destroying it. */
export default function DestructionDialog({ locationId, myName, onClose }: { locationId: Id<"locations">; myName: string; onClose: () => void }) {
  const record = useMutation(api.medWaste.recordDestruction);
  const residents = useQuery(api.leads.list, {});
  const [leadId, setLeadId] = useState("none");
  const meds = useQuery(api.medications.listByResident, leadId !== "none" ? { leadId: leadId as Id<"leads"> } : "skip");
  const [medicationId, setMedicationId] = useState("none");
  const [f, setF] = useState({
    medName: "", quantity: "", rxNumber: "", isControlled: false, reason: "discontinued" as DestructionReason,
    method: "drug_disposal_kit" as DestructionMethod, destroyedOn: todayLocal(), witnessName: "", witnessTitle: "",
    secondWitnessName: "", secondWitnessTitle: "", notes: "",
  });
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const current = (residents ?? []).filter((r) => r.stage === "moved_in" || r.stage === "moved_out");

  const pickMed = (id: string) => {
    setMedicationId(id);
    const med = meds?.find((m) => m._id === id);
    if (med) set({ medName: `${med.name} ${med.dose}`, isControlled: !!med.isControlled });
  };

  const save = async () => {
    setBusy(true);
    try {
      await record({
        locationId, leadId: leadId === "none" ? undefined : (leadId as Id<"leads">),
        medicationId: medicationId === "none" ? undefined : (medicationId as Id<"medications">),
        ...f, rxNumber: f.rxNumber || undefined, witnessTitle: f.witnessTitle || undefined,
        secondWitnessTitle: f.secondWitnessTitle || undefined, notes: f.notes || undefined,
      });
      toast.success("Destruction recorded");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Record medication destruction</DialogTitle>
          <DialogDescription>Destroy it in front of your witness, then record it here. You ({myName || "you"}) sign as the person destroying it; two witnesses sign with you.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Resident</Label>
            <Select value={leadId} onValueChange={(v) => { setLeadId(v); setMedicationId("none"); }}>
              <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">House stock / not a resident's</SelectItem>
                {current.map((r) => <SelectItem key={r._id} value={r._id}>{r.firstName} {r.lastName}{r.unitNumber ? ` · ${r.unitNumber}` : ""}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {meds && meds.length > 0 && (
            <div className="space-y-1.5 sm:col-span-2">
              <Label>From their chart</Label>
              <Select value={medicationId} onValueChange={pickMed}>
                <SelectTrigger className="w-full cursor-pointer"><SelectValue placeholder="Pick a medication" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Type it instead</SelectItem>
                  {meds.map((m) => <SelectItem key={m._id} value={m._id}>{m.name} {m.dose}{m.isActive ? "" : " (stopped)"}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="md-med">Medication and strength</Label>
            <Input id="md-med" value={f.medName} onChange={(e) => set({ medName: e.target.value })} placeholder="Lorazepam 0.5 mg" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="md-qty">Quantity</Label>
            <Input id="md-qty" value={f.quantity} onChange={(e) => set({ quantity: e.target.value })} placeholder="14 tablets" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="md-rx">Rx number</Label>
            <Input id="md-rx" value={f.rxNumber} onChange={(e) => set({ rxNumber: e.target.value })} placeholder="6012345" />
          </div>
          <label className="flex items-center gap-2 text-sm sm:col-span-2 cursor-pointer">
            <Checkbox checked={f.isControlled} onCheckedChange={(c) => set({ isControlled: c === true })} />Controlled substance (needs a nurse or pharmacist witness)
          </label>
          <div className="space-y-1.5">
            <Label>Reason</Label>
            <Select value={f.reason} onValueChange={(v) => set({ reason: v as DestructionReason })}>
              <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
              <SelectContent>{DESTRUCTION_REASONS.map((r) => <SelectItem key={r.key} value={r.key}>{r.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Method</Label>
            <Select value={f.method} onValueChange={(v) => set({ method: v as DestructionMethod })}>
              <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
              <SelectContent>{METHODS.map((m) => <SelectItem key={m.key} value={m.key}>{m.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="md-date">Date destroyed</Label>
            <Input id="md-date" type="date" value={f.destroyedOn} max={todayLocal()} onChange={(e) => set({ destroyedOn: e.target.value })} />
          </div>
          <div />
          <div className="space-y-1.5">
            <Label htmlFor="md-wit">Witness name</Label>
            <Input id="md-wit" value={f.witnessName} onChange={(e) => set({ witnessName: e.target.value })} placeholder="Maria Lopez" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="md-wt">Witness title</Label>
            <Input id="md-wt" value={f.witnessTitle} onChange={(e) => set({ witnessTitle: e.target.value })} placeholder={f.isControlled ? "RN" : "Med Tech"} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="md-wit2">Second witness name</Label>
            <Input id="md-wit2" value={f.secondWitnessName} onChange={(e) => set({ secondWitnessName: e.target.value })} placeholder="Sam Lee" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="md-wt2">Second witness title</Label>
            <Input id="md-wt2" value={f.secondWitnessTitle} onChange={(e) => set({ secondWitnessTitle: e.target.value })} placeholder="Administrator" />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="md-notes">Notes</Label>
            <Textarea id="md-notes" rows={2} value={f.notes} onChange={(e) => set({ notes: e.target.value })} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy} className="cursor-pointer">Cancel</Button>
          <Button onClick={save} disabled={busy || !f.medName.trim() || !f.quantity.trim() || !f.witnessName.trim() || !f.secondWitnessName.trim()} className="cursor-pointer">{busy && <Spinner />}Record</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
