import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { validateTraining } from "@/convex/vehiclesLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { localToday } from "@/lib/day.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { TRAINING_TOPICS } from "../_lib/vehicles.ts";

type Props = { locationId: Id<"locations">; onClose: () => void };

export default function TrainingDialog({ locationId, onClose }: Props) {
  const staff = useQuery(api.vehicles.staffOptions, { locationId });
  const log = useMutation(api.vehicles.logTraining);
  const [staffId, setStaffId] = useState("");
  const [date, setDate] = useState(localToday);
  const [topic, setTopic] = useState("");
  const [expires, setExpires] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const person = staff?.find((s) => s._id === staffId);
  const error = validateTraining({ staffName: person?.name ?? "", date, topic, expires: expires || undefined, notes }, localToday());

  const submit = async () => {
    if (!person) return;
    setBusy(true);
    try {
      await log({ locationId, staffId: person._id, date, topic: topic.trim(), expires: expires || undefined, notes: notes.trim() || undefined });
      toast.success("Training logged. The Executive Director can now approve it.");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't log the training"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Log driver training</DialogTitle>
          <DialogDescription>Training for staff who drive residents. It counts once the Executive Director approves it.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Staff member</Label>
            <Select value={staffId} onValueChange={setStaffId} disabled={!staff}>
              <SelectTrigger className="w-full cursor-pointer"><SelectValue placeholder={staff ? "Pick a staff member" : "Loading staff"} /></SelectTrigger>
              <SelectContent>
                {(staff ?? []).map((s) => <SelectItem key={s._id} value={s._id}>{s.name}{s.isDriver ? " (driver)" : ""}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tr-topic">Training</Label>
            <Input id="tr-topic" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Defensive driving" maxLength={120} />
            <div className="flex flex-wrap gap-1">
              {TRAINING_TOPICS.map((t) => (
                <button key={t} type="button" onClick={() => setTopic(t)}
                  className="rounded-full border px-2 py-0.5 text-[11px] bg-background hover:bg-muted cursor-pointer">{t}</button>
              ))}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="tr-date">Date</Label>
              <Input id="tr-date" type="date" value={date} max={localToday()} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tr-exp">Renew by (optional)</Label>
              <Input id="tr-exp" type="date" value={expires} min={date} onChange={(e) => setExpires(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tr-notes">Notes (optional)</Label>
            <Textarea id="tr-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={1000} placeholder="Road test with the Executive Director" />
          </div>
          {person && topic.trim() && error && <p className="text-xs text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button disabled={!!error || busy} onClick={submit} className="cursor-pointer">{busy && <Spinner />}Log training</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
