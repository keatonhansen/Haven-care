import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { LIMITS, OUTSIDE_VISIT_LABELS, OUTSIDE_VISIT_TYPES } from "@/convex/outsideVisitLogic.ts";
import type { OutsideVisitType } from "@/convex/outsideVisitLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { localToday } from "@/lib/day.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { localDay, localTime, needsVan, toIso } from "./visit-lib.ts";
import type { Visit } from "./visit-lib.ts";

type Props = {
  onClose: () => void;
  locationId?: Id<"locations">;
  /** Booking from a resident's page: the resident is fixed. */
  leadId?: Id<"leads">;
  /** Editing an existing visit. */
  visit?: Visit;
  defaultDay?: string;
};

/** Book or edit an outside visit. New visits can book the ride there in the same step. */
export default function VisitDialog({ onClose, locationId, leadId, visit, defaultDay }: Props) {
  const residents = useQuery(api.outsideVisits.residents, leadId || visit ? "skip" : { locationId });
  const schedule = useMutation(api.outsideVisits.schedule);
  const update = useMutation(api.outsideVisits.update);

  const [resident, setResident] = useState<string>(leadId ?? "");
  const [type, setType] = useState<OutsideVisitType>(visit && visit.type in OUTSIDE_VISIT_LABELS ? (visit.type as OutsideVisitType) : "doctor");
  const [providerName, setProviderName] = useState(visit?.providerName ?? "");
  const [providerPhone, setProviderPhone] = useState(visit?.providerPhone ?? "");
  const [location, setLocation] = useState(visit?.location ?? "");
  const [reason, setReason] = useState(visit?.reason ?? "");
  const [notes, setNotes] = useState(visit?.notes ?? "");
  const [day, setDay] = useState(visit ? localDay(visit.startTime) : (defaultDay ?? localToday()));
  const [start, setStart] = useState(visit ? localTime(visit.startTime) : "10:00");
  const [end, setEnd] = useState(visit ? localTime(visit.endTime) : "11:00");
  const [bookRide, setBookRide] = useState(true);
  const [escort, setEscort] = useState(false);
  const [van, setVan] = useState(false);
  const [saving, setSaving] = useState(false);

  const pickResident = (id: string) => {
    setResident(id);
    const r = residents?.find((x) => x._id === id);
    setVan(needsVan(r?.mobilityAids ?? null));
    if (r?.primaryPhysician && !providerName && type === "doctor") setProviderName(r.primaryPhysician);
  };

  const submit = async () => {
    if (!visit && !resident) return toast.error("Pick a resident");
    setSaving(true);
    const fields = {
      type, providerName, providerPhone, location, reason, notes,
      startTime: toIso(day, start), endTime: toIso(day, end),
    };
    try {
      if (visit) {
        const { rideMoved } = await update({ id: visit._id, ...fields });
        toast.success(rideMoved ? "Visit updated. The ride moved with it." : "Visit updated");
      } else {
        await schedule({ leadId: resident as Id<"leads">, ...fields, ride: bookRide ? { escortNeeded: escort, wheelchairVan: van } : undefined });
        toast.success(bookRide ? "Visit and ride booked" : "Visit booked");
      }
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the visit"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{visit ? "Edit outside visit" : "Book an outside visit"}</DialogTitle>
          <DialogDescription>Doctor, dental, eye and hearing visits away from the community.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {!leadId && !visit && (
            <div className="space-y-1.5">
              <Label>Resident</Label>
              <Select value={resident} onValueChange={pickResident}>
                <SelectTrigger className="cursor-pointer"><SelectValue placeholder={residents === undefined ? "Loading..." : "Pick a resident"} /></SelectTrigger>
                <SelectContent>
                  {(residents ?? []).map((r) => (
                    <SelectItem key={r._id} value={r._id}>{r.name}{r.unitNumber ? ` · Unit ${r.unitNumber}` : ""}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1.5">
            <Label>Kind of visit</Label>
            <div className="flex flex-wrap gap-1.5">
              {OUTSIDE_VISIT_TYPES.map((t) => (
                <Button key={t} type="button" size="sm" variant={type === t ? "default" : "secondary"} onClick={() => setType(t)} className="cursor-pointer">
                  {OUTSIDE_VISIT_LABELS[t]}
                </Button>
              ))}
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Provider</Label>
              <Input value={providerName} maxLength={LIMITS.text} onChange={(e) => setProviderName(e.target.value)} placeholder="Dr. Sarah Chen" />
            </div>
            <div className="space-y-1.5">
              <Label>Office phone</Label>
              <Input value={providerPhone} maxLength={LIMITS.phone} onChange={(e) => setProviderPhone(e.target.value)} placeholder="(435) 555-0142" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Address</Label>
            <Input value={location} maxLength={LIMITS.text * 2} onChange={(e) => setLocation(e.target.value)} placeholder="Red Rock Family Medicine, 400 E Tabernacle St" />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5 col-span-3 sm:col-span-1">
              <Label>Date</Label>
              <Input type="date" value={day} onChange={(e) => setDay(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Starts</Label>
              <Input type="time" value={start} onChange={(e) => setStart(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Ends</Label>
              <Input type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Reason for visit</Label>
            <Input value={reason} maxLength={LIMITS.text * 2} onChange={(e) => setReason(e.target.value)} placeholder="Annual physical, bring med list" />
          </div>
          <div className="space-y-1.5">
            <Label>Notes for staff</Label>
            <Textarea value={notes} maxLength={LIMITS.notes} rows={2} onChange={(e) => setNotes(e.target.value)} placeholder="Daughter will meet them there" />
          </div>
          {!visit && (
            <div className="rounded-lg border p-3 space-y-2.5 bg-muted/30">
              <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                <Checkbox checked={bookRide} onCheckedChange={(c) => setBookRide(c === true)} />
                Book a ride with community transportation
              </label>
              {bookRide && (
                <div className="pl-6 space-y-2">
                  <p className="text-xs text-muted-foreground">Pickup is set 30 minutes before the visit. Drivers see it on their run sheet.</p>
                  <label className="flex items-center gap-2 text-sm cursor-pointer">
                    <Checkbox checked={van} onCheckedChange={(c) => setVan(c === true)} />Wheelchair van
                  </label>
                  <label className="flex items-center gap-2 text-sm cursor-pointer">
                    <Checkbox checked={escort} onCheckedChange={(c) => setEscort(c === true)} />Staff escort needed
                  </label>
                </div>
              )}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={submit} disabled={saving} className="cursor-pointer">{saving ? "Saving..." : visit ? "Save changes" : "Book visit"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
