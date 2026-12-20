import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { cn } from "@/lib/utils.ts";
import { REFILL_THRESHOLD, TIME_WINDOW_OPTIONS, errorMessage, parseDoseCount, suggestTimeWindows } from "@/lib/physician-orders.ts";
import type { QueueOrder } from "./order-card.tsx";
import { useAllergyOverride } from "@/components/allergy-override.tsx";

type DialogProps = { order: QueueOrder | null; onClose: () => void };

export function MatchResidentDialog({ order, onClose }: DialogProps) {
  const residents = useQuery(api.physicianOrders.residentOptions, order ? {} : "skip");
  const matchResident = useMutation(api.physicianOrders.matchResident);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Id<"leads"> | null>(null);

  // Rank exact name/DOB matches first so the likely resident is on top
  const ranked = useMemo(() => {
    if (!residents || !order) return [];
    const q = search.trim().toLowerCase();
    const score = (r: (typeof residents)[number]) => {
      let s = 0;
      if (r.lastName.toLowerCase() === order.residentLastName.toLowerCase()) s += 2;
      if (r.firstName.toLowerCase() === order.residentFirstName.toLowerCase()) s += 1;
      if (order.residentDob && r.dateOfBirth === order.residentDob) s += 3;
      return s;
    };
    return residents
      .filter((r) => !q || `${r.firstName} ${r.lastName}`.toLowerCase().includes(q) || r.unitNumber?.toLowerCase().includes(q))
      .map((r) => ({ ...r, score: score(r) }))
      .sort((a, b) => b.score - a.score);
  }, [residents, order, search]);

  const close = () => { setSearch(""); setSelected(null); onClose(); };

  const handleMatch = async () => {
    if (!order || !selected) return;
    try {
      await matchResident({ id: order._id, leadId: selected });
      toast.success("Order matched to resident");
      close();
    } catch (err) {
      toast.error(errorMessage(err, "Could not match order"));
    }
  };

  return (
    <Dialog open={!!order} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Match to Resident</DialogTitle>
          <DialogDescription>
            Ordered for <strong>{order?.residentFirstName} {order?.residentLastName}</strong>
            {order?.residentDob ? ` (DOB ${order.residentDob})` : ""}
          </DialogDescription>
        </DialogHeader>
        <Input placeholder="Search by name or unit" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="max-h-72 overflow-y-auto space-y-1.5">
          {residents === undefined ? (
            <p className="text-sm text-muted-foreground p-2">Loading residents...</p>
          ) : ranked.length === 0 ? (
            <p className="text-sm text-muted-foreground p-2">No residents found.</p>
          ) : ranked.map((r) => (
            <button
              key={r._id}
              type="button"
              onClick={() => setSelected(r._id)}
              className={cn(
                "w-full text-left rounded-lg border px-3 py-2 text-sm cursor-pointer transition-colors",
                selected === r._id ? "border-primary bg-primary/5" : "hover:bg-muted",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{r.firstName} {r.lastName}</span>
                {r.score >= 3 && <span className="text-xs text-green-700 dark:text-green-400 font-medium">Likely match</span>}
              </div>
              <p className="text-xs text-muted-foreground">
                {r.unitNumber ? `Unit ${r.unitNumber}` : "No unit"}{r.dateOfBirth ? ` · DOB ${r.dateOfBirth}` : ""}
              </p>
            </button>
          ))}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={close}>Cancel</Button>
          <Button onClick={handleMatch} disabled={!selected}>Match Resident</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DeliverDialog({ order, onClose }: DialogProps) {
  const markDelivered = useMutation(api.physicianOrders.markDelivered);
  const allergy = useAllergyOverride();
  const [windows, setWindows] = useState<string[] | null>(null);
  const [doses, setDoses] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const isPrn = order?.type === "prn";
  const isRefill = !!order?.refillOfMedicationId;
  const current = windows ?? (order ? suggestTimeWindows(order.frequency) : []);
  const dosesValue = doses ?? parseDoseCount(order?.quantity);
  const dosesNum = dosesValue.trim() ? Number(dosesValue) : undefined;
  const dosesInvalid = dosesNum !== undefined && (!Number.isInteger(dosesNum) || dosesNum < 0);
  const needsWindows = !isPrn && !isRefill;

  const close = () => { setWindows(null); setDoses(null); onClose(); };
  const toggle = (w: string) =>
    setWindows(current.includes(w) ? current.filter((x) => x !== w) : [...current, w]);

  const handleDeliver = async () => {
    if (!order || dosesInvalid) return;
    setSaving(true);
    try {
      await allergy.guard(
        async (allergyOverrideReason) => {
          await markDelivered({ id: order._id, timeWindows: needsWindows ? current : [], dosesSupplied: dosesNum, allergyOverrideReason });
        },
        () => {
          toast.success(isRefill
            ? `${order.medicationName} restocked for ${order.residentName ?? "the resident"}`
            : `${order.medicationName} is now live on ${order.residentName ?? "the resident"}'s eMAR`);
          close();
        },
      );
    } catch (err) {
      toast.error(errorMessage(err, "Could not mark delivered"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
    {allergy.dialog}
    <Dialog open={!!order} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{isRefill ? "Confirm Refill Delivery" : "Confirm Delivery"}</DialogTitle>
          <DialogDescription>
            {order?.medicationName} {order?.dose} for {order?.residentName}.{" "}
            {isRefill ? "The doses will be added to the existing Med Pass supply." : "Once delivered it will appear on the Med Pass for med techs."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label>Doses delivered</Label>
          <Input type="number" min={0} placeholder="30" value={dosesValue} onChange={(e) => setDoses(e.target.value)} />
          <p className="text-xs text-muted-foreground">
            Used to count down supply. A refill request goes to the physician automatically at {REFILL_THRESHOLD} doses left. Leave blank to skip tracking.
          </p>
          {dosesInvalid && <p className="text-xs text-destructive">Enter a whole number.</p>}
        </div>
        {isRefill ? null : isPrn ? (
          <p className="text-sm text-muted-foreground">This is an as-needed (PRN) medication, so it will be available any time on the Med Pass.</p>
        ) : (
          <div className="space-y-2">
            <Label>Administration times</Label>
            <p className="text-xs text-muted-foreground">Ordered: “{order?.frequency}”</p>
            <div className="grid grid-cols-2 gap-2">
              {TIME_WINDOW_OPTIONS.map((opt) => (
                <label key={opt.value} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm cursor-pointer hover:bg-muted">
                  <Checkbox checked={current.includes(opt.value)} onCheckedChange={() => toggle(opt.value)} />
                  {opt.label}
                </label>
              ))}
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={close}>Cancel</Button>
          <Button onClick={handleDeliver} disabled={saving || dosesInvalid || (needsWindows && current.length === 0)}>
            {saving ? "Saving..." : "Mark Delivered"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}

export function RejectDialog({ order, onClose }: DialogProps) {
  const reject = useMutation(api.physicianOrders.reject);
  const [reason, setReason] = useState("");
  const close = () => { setReason(""); onClose(); };

  const handleReject = async () => {
    if (!order) return;
    try {
      await reject({ id: order._id, reason });
      toast.success("Order rejected");
      close();
    } catch (err) {
      toast.error(errorMessage(err, "Could not reject order"));
    }
  };

  return (
    <Dialog open={!!order} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Reject Order</DialogTitle>
          <DialogDescription>{order?.medicationName} {order?.dose} from {order?.physicianName}</DialogDescription>
        </DialogHeader>
        <Textarea rows={3} placeholder="Duplicate order, resident not found, needs clarification..." value={reason} onChange={(e) => setReason(e.target.value)} />
        <DialogFooter>
          <Button variant="ghost" onClick={close}>Cancel</Button>
          <Button variant="destructive" onClick={handleReject} disabled={!reason.trim()}>Reject Order</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
