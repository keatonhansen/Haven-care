import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { ROOM_TYPE_LABELS } from "@/convex/availabilityLogic.ts";
import { parseCents } from "@/convex/trustLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import type { WaitlistRow } from "../_lib/board.ts";

function Chips({ options, value, onChange }: { options: { value: string; label: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => toggle(o.value)}
          className={cn("rounded-full border px-3 py-1 text-xs cursor-pointer transition-colors", value.includes(o.value) ? "bg-primary text-primary-foreground border-primary" : "hover:bg-muted")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const centsText = (c: number | undefined) => (c ? (c / 100).toFixed(2) : "");

type Props = { open: boolean; onClose: () => void; entry: WaitlistRow | null; locationId: Id<"locations">; wings: string[] };

/** Add someone to the waitlist, or edit their preferences and deposit. */
export default function EntryDialog({ open, onClose, entry, locationId, wings }: Props) {
  const add = useMutation(api.waitlist.add);
  const update = useMutation(api.waitlist.update);
  const candidates = useQuery(api.waitlist.candidates, open && !entry ? { locationId } : "skip");
  const [leadId, setLeadId] = useState("");
  const [roomTypes, setRoomTypes] = useState<string[]>(entry?.roomTypes ?? []);
  const [wingPrefs, setWingPrefs] = useState<string[]>(entry?.wings ?? []);
  const [desiredBy, setDesiredBy] = useState(entry?.desiredBy ?? "");
  const [notes, setNotes] = useState(entry?.notes ?? "");
  const [deposit, setDeposit] = useState(centsText(entry?.depositCents));
  const [paidOn, setPaidOn] = useState(entry?.depositPaidOn ?? "");
  const [refundedOn, setRefundedOn] = useState(entry?.depositRefundedOn ?? "");
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!entry && !leadId) return toast.error("Pick who to add");
    const depositCents = deposit.trim() ? parseCents(deposit) : undefined;
    if (depositCents === null) return toast.error("Enter the deposit like 500 or 500.00");
    if (paidOn && !depositCents) return toast.error("Enter the deposit amount");
    const prefs = { roomTypes, wings: wingPrefs, desiredBy: desiredBy || undefined, notes: notes || undefined, depositCents: depositCents || undefined, depositPaidOn: paidOn || undefined };
    setBusy(true);
    try {
      if (entry) await update({ id: entry._id, ...prefs, depositRefundedOn: refundedOn || undefined });
      else await add({ leadId: leadId as Id<"leads">, ...prefs });
      toast.success(entry ? "Waitlist entry updated" : "Added to the waitlist");
      onClose();
    } catch (e) {
      toast.error(errorText(e, "Couldn't save"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{entry ? entry.name : "Add to waitlist"}</DialogTitle>
          <DialogDescription>Leave preferences blank to match any apartment.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {!entry && (
            <div className="space-y-1.5">
              <Label>Prospect</Label>
              <Select value={leadId || undefined} onValueChange={setLeadId}>
                <SelectTrigger className="cursor-pointer"><SelectValue placeholder={candidates?.length === 0 ? "No prospects available" : "Pick a lead"} /></SelectTrigger>
                <SelectContent>{(candidates ?? []).map((c) => <SelectItem key={c._id} value={c._id}>{c.name} <span className="text-muted-foreground capitalize">· {c.stage}</span></SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1.5">
            <Label>Apartment type</Label>
            <Chips options={Object.entries(ROOM_TYPE_LABELS).map(([value, label]) => ({ value, label }))} value={roomTypes} onChange={setRoomTypes} />
          </div>
          {wings.length > 0 && (
            <div className="space-y-1.5">
              <Label>Wing</Label>
              <Chips options={wings.map((w) => ({ value: w, label: w }))} value={wingPrefs} onChange={setWingPrefs} />
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="desired">Wants to move by</Label>
            <Input id="desired" type="date" value={desiredBy} onChange={(e) => setDesiredBy(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="dep">Waitlist deposit</Label>
              <Input id="dep" inputMode="decimal" value={deposit} onChange={(e) => setDeposit(e.target.value)} placeholder="500.00" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="paid">Paid on</Label>
              <div className="flex gap-1">
                <Input id="paid" type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
                {!paidOn && deposit && <Button type="button" variant="ghost" size="sm" onClick={() => setPaidOn(todayLocal())}>Today</Button>}
              </div>
            </div>
          </div>
          {entry && paidOn && (
            <div className="space-y-1.5">
              <Label htmlFor="ref">Deposit refunded on</Label>
              <Input id="ref" type="date" value={refundedOn} onChange={(e) => setRefundedOn(e.target.value)} />
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="wn">Notes</Label>
            <Textarea id="wn" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Wants a ground floor near the dining room" rows={2} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={busy}>{busy ? "Saving..." : entry ? "Save" : "Add to waitlist"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
