import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { ROUTE_LABELS, errorMessage } from "@/lib/physician-orders.ts";
import { useAllergyOverride } from "@/components/allergy-override.tsx";

type Route = Doc<"physician_orders">["route"];
type MedType = Doc<"physician_orders">["type"];

const EMPTY = {
  leadId: "", physicianName: "", medicationName: "", dose: "", route: "oral" as Route,
  frequency: "", type: "scheduled" as MedType, instructions: "", quantity: "", refills: "",
};

/** For orders phoned or faxed in: staff enter it directly, already matched to a resident */
export default function StaffOrderDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const residents = useQuery(api.physicianOrders.residentOptions, open ? {} : "skip");
  const createOrder = useMutation(api.physicianOrders.createStaffOrder);
  const allergy = useAllergyOverride();
  const [f, setF] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof typeof EMPTY>(k: K, val: (typeof EMPTY)[K]) => setF((p) => ({ ...p, [k]: val }));

  const valid = f.leadId && f.physicianName.trim() && f.medicationName.trim() && f.dose.trim() && f.frequency.trim();
  const close = () => { setF(EMPTY); onClose(); };

  const handleSave = async () => {
    if (!valid) return;
    setSaving(true);
    try {
      const refills = f.refills ? Number(f.refills) : undefined;
      const args = {
        leadId: f.leadId as Id<"leads">,
        physicianName: f.physicianName.trim(),
        medicationName: f.medicationName.trim(),
        dose: f.dose.trim(),
        route: f.route,
        frequency: f.frequency.trim(),
        type: f.type,
        instructions: f.instructions.trim() || undefined,
        quantity: f.quantity.trim() || undefined,
        refills: refills !== undefined && Number.isFinite(refills) ? refills : undefined,
      };
      await allergy.guard(
        async (allergyOverrideReason) => { await createOrder({ ...args, allergyOverrideReason }); },
        () => { toast.success("Order added to the queue"); close(); },
      );
    } catch (err) {
      toast.error(errorMessage(err, "Could not add order"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
    {allergy.dialog}
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Enter Order Manually</DialogTitle>
          <DialogDescription>For orders received by phone or fax.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Resident *</Label>
            <Select value={f.leadId || undefined} onValueChange={(v) => set("leadId", v)}>
              <SelectTrigger className="w-full"><SelectValue placeholder={residents === undefined ? "Loading..." : "Select resident"} /></SelectTrigger>
              <SelectContent>
                {residents?.map((r) => (
                  <SelectItem key={r._id} value={r._id}>{r.lastName}, {r.firstName}{r.unitNumber ? ` · Unit ${r.unitNumber}` : ""}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5 sm:col-span-2"><Label>Physician *</Label><Input placeholder="Dr. Sarah Chen" value={f.physicianName} onChange={(e) => set("physicianName", e.target.value)} /></div>
          <div className="space-y-1.5"><Label>Medication *</Label><Input placeholder="Lisinopril" value={f.medicationName} onChange={(e) => set("medicationName", e.target.value)} /></div>
          <div className="space-y-1.5"><Label>Dose *</Label><Input placeholder="10 mg" value={f.dose} onChange={(e) => set("dose", e.target.value)} /></div>
          <div className="space-y-1.5">
            <Label>Route</Label>
            <Select value={f.route} onValueChange={(v) => set("route", v as Route)}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(ROUTE_LABELS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Schedule</Label>
            <Select value={f.type} onValueChange={(v) => set("type", v as MedType)}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="scheduled">Scheduled</SelectItem>
                <SelectItem value="prn">As needed (PRN)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5 sm:col-span-2"><Label>Frequency *</Label><Input placeholder="Twice daily" value={f.frequency} onChange={(e) => set("frequency", e.target.value)} /></div>
          <div className="space-y-1.5"><Label>Quantity</Label><Input placeholder="60 tablets" value={f.quantity} onChange={(e) => set("quantity", e.target.value)} /></div>
          <div className="space-y-1.5"><Label>Refills</Label><Input type="number" min={0} placeholder="3" value={f.refills} onChange={(e) => set("refills", e.target.value)} /></div>
          <div className="space-y-1.5 sm:col-span-2"><Label>Instructions</Label><Textarea rows={2} placeholder="Take with food" value={f.instructions} onChange={(e) => set("instructions", e.target.value)} /></div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={close}>Cancel</Button>
          <Button onClick={handleSave} disabled={!valid || saving}>{saving ? "Saving..." : "Add to Queue"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}
