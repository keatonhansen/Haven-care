import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { LAB_PRESETS, LIMITS, addDays } from "@/convex/labsLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { localToday } from "@/lib/day.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

type Props = {
  onClose: () => void;
  /** Ordering from a resident's page: the resident is fixed. */
  leadId?: Id<"leads">;
  locationId?: Id<"locations">;
  physicianOrders?: { _id: Id<"physician_orders">; label: string }[];
};

/** Record a lab the provider ordered and when it is due. */
export default function OrderLabDialog({ onClose, leadId, locationId, physicianOrders }: Props) {
  const residents = useQuery(api.labs.residents, leadId ? "skip" : { locationId });
  const order = useMutation(api.labs.order);
  const today = localToday();
  const [resident, setResident] = useState<string>(leadId ?? "");
  const [testName, setTestName] = useState("");
  const [labName, setLabName] = useState("");
  const [orderedBy, setOrderedBy] = useState("");
  const [orderedOn, setOrderedOn] = useState(today);
  const [dueOn, setDueOn] = useState(addDays(today, 3));
  const [notes, setNotes] = useState("");
  const [linked, setLinked] = useState("none");
  const [saving, setSaving] = useState(false);

  const pickResident = (id: string) => {
    setResident(id);
    const r = residents?.find((x) => x._id === id);
    if (r?.primaryPhysician && !orderedBy) setOrderedBy(r.primaryPhysician);
  };

  const submit = async () => {
    if (!resident) return toast.error("Pick a resident");
    setSaving(true);
    try {
      await order({
        leadId: resident as Id<"leads">, testName, labName: labName || undefined, orderedBy: orderedBy || undefined,
        orderedOn, dueOn, notes: notes || undefined,
        physicianOrderId: linked === "none" ? undefined : (linked as Id<"physician_orders">), today,
      });
      toast.success("Lab ordered");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the lab"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Order a lab</DialogTitle></DialogHeader>
        <div className="space-y-4">
          {!leadId && (
            <div className="space-y-1.5">
              <Label>Resident</Label>
              <Select value={resident} onValueChange={pickResident}>
                <SelectTrigger className="cursor-pointer"><SelectValue placeholder={residents ? "Pick a resident" : "Loading..."} /></SelectTrigger>
                <SelectContent>
                  {(residents ?? []).map((r) => <SelectItem key={r._id} value={r._id}>{r.name}{r.unit ? ` · Unit ${r.unit}` : ""}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1.5">
            <Label>Test</Label>
            <Input value={testName} maxLength={LIMITS.testName} onChange={(e) => setTestName(e.target.value)} placeholder="CBC" list="lab-presets" />
            <datalist id="lab-presets">{LAB_PRESETS.map((p) => <option key={p.name} value={p.name} />)}</datalist>
            <div className="flex flex-wrap gap-1 pt-1">
              {LAB_PRESETS.slice(0, 6).map((p) => (
                <button key={p.name} type="button" onClick={() => setTestName(p.name)}
                  className="rounded-full border px-2.5 py-0.5 text-xs hover:bg-accent cursor-pointer">{p.name}</button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Ordered on</Label>
              <Input type="date" value={orderedOn} max={today} onChange={(e) => setOrderedOn(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Due by</Label>
              <Input type="date" value={dueOn} min={orderedOn} onChange={(e) => setDueOn(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Ordering provider</Label>
              <Input value={orderedBy} maxLength={LIMITS.orderedBy} onChange={(e) => setOrderedBy(e.target.value)} placeholder="Dr. Jane Smith" />
            </div>
            <div className="space-y-1.5">
              <Label>Lab</Label>
              <Input value={labName} maxLength={LIMITS.labName} onChange={(e) => setLabName(e.target.value)} placeholder="Quest, mobile draw" />
            </div>
          </div>
          {physicianOrders && physicianOrders.length > 0 && (
            <div className="space-y-1.5">
              <Label>From physician order</Label>
              <Select value={linked} onValueChange={setLinked}>
                <SelectTrigger className="cursor-pointer"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Not linked</SelectItem>
                  {physicianOrders.map((o) => <SelectItem key={o._id} value={o._id}>{o.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1.5">
            <Label>Notes</Label>
            <Textarea value={notes} maxLength={LIMITS.notes} rows={2} onChange={(e) => setNotes(e.target.value)} placeholder="Fasting. Draw before breakfast." />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={submit} disabled={saving} className="cursor-pointer">{saving ? "Saving..." : "Order lab"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
