import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { LIMITS } from "@/convex/councilLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import type { Meeting } from "../_lib/council.ts";

type Props =
  | { mode: "create"; locationId: Id<"locations">; onClose: () => void; onCreated?: (id: Id<"council_meetings">) => void }
  | { mode: "edit"; meeting: Meeting; onClose: () => void };

/** Schedule a new council meeting, or edit the date, time, place and agenda. */
export default function MeetingDialog(props: Props) {
  const existing = props.mode === "edit" ? props.meeting : null;
  const schedule = useMutation(api.council.schedule);
  const update = useMutation(api.council.updateDetails);
  const [meetingDate, setDate] = useState(existing?.meetingDate ?? todayLocal());
  const [startTime, setTime] = useState(existing?.startTime ?? "14:00");
  const [place, setPlace] = useState(existing?.place ?? "");
  const [agenda, setAgenda] = useState(existing?.agenda ?? "");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!meetingDate) return toast.error("Pick the meeting date");
    setBusy(true);
    const fields = { meetingDate, startTime: startTime || undefined, place: place || undefined, agenda: agenda || undefined };
    try {
      if (props.mode === "create") {
        const id = await schedule({ locationId: props.locationId, ...fields });
        toast.success("Meeting scheduled");
        props.onCreated?.(id);
      } else {
        await update({ id: props.meeting._id, ...fields });
        toast.success("Meeting updated");
      }
      props.onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the meeting"));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && props.onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{existing ? "Edit meeting" : "Schedule a council meeting"}</DialogTitle>
          <DialogDescription>Open concerns from earlier meetings are added to the agenda automatically.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="m-date">Date</Label>
              <Input id="m-date" type="date" value={meetingDate} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="m-time">Start time</Label>
              <Input id="m-time" type="time" value={startTime} onChange={(e) => setTime(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="m-place">Location</Label>
            <Input id="m-place" placeholder="Activity room" maxLength={LIMITS.place} value={place} onChange={(e) => setPlace(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="m-agenda">New business <span className="text-muted-foreground font-normal">(optional)</span></Label>
            <Textarea id="m-agenda" rows={4} maxLength={LIMITS.agenda} placeholder="Holiday party plans, new menu feedback" value={agenda} onChange={(e) => setAgenda(e.target.value)} />
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={props.onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={save} disabled={busy} className="cursor-pointer">{busy && <Spinner />}{existing ? "Save" : "Schedule"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
