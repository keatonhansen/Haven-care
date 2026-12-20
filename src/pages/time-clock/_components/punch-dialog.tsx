import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { PunchRow } from "@/convex/timeClock.ts";
import { breakMinutes } from "@/convex/timeClockLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { errorText, fromLocalInput, toLocalInput, tzOffset } from "../_lib/format.ts";

type Props =
  | { mode: "edit"; punch: PunchRow; staffName: string; onClose: () => void }
  | { mode: "add"; userId: Id<"users">; staffName: string; onClose: () => void };

/** Manager fix for a punch (or a missed one), always with a reason for the audit log. */
export default function PunchDialog(props: Props) {
  const editPunch = useMutation(api.timeClock.editPunch);
  const addPunch = useMutation(api.timeClock.addPunch);
  const deletePunch = useMutation(api.timeClock.deletePunch);
  const punch = props.mode === "edit" ? props.punch : null;
  const [inAt, setInAt] = useState(punch ? toLocalInput(punch.clockInAt) : "");
  const [outAt, setOutAt] = useState(punch?.clockOutAt ? toLocalInput(punch.clockOutAt) : "");
  const [breakMins, setBreakMins] = useState(punch ? String(breakMinutes(punch, Date.now())) : "30");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const clockInAt = fromLocalInput(inAt);
    const clockOutAt = fromLocalInput(outAt);
    const brk = breakMins.trim() === "" ? 0 : Number(breakMins);
    if (!clockInAt) return toast.error("Enter a clock-in time");
    if (props.mode === "add" && !clockOutAt) return toast.error("Enter a clock-out time");
    if (!Number.isInteger(brk) || brk < 0) return toast.error("Break minutes must be a whole number");
    if (!reason.trim()) return toast.error("Add a reason for the change");
    setBusy(true);
    try {
      const common = { clockInAt, breakMinutes: brk, reason, tzOffsetMinutes: tzOffset() };
      if (props.mode === "edit") await editPunch({ punchId: props.punch._id, ...common, clockOutAt: clockOutAt ?? undefined });
      else await addPunch({ userId: props.userId, ...common, clockOutAt: clockOutAt ?? "" });
      toast.success(props.mode === "edit" ? "Punch updated" : "Missed punch added");
      props.onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the punch"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!punch) return;
    if (!reason.trim()) return toast.error("Add a reason before removing the punch");
    setBusy(true);
    try {
      await deletePunch({ punchId: punch._id, reason });
      toast.success("Punch removed");
      props.onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't remove the punch"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && props.onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{props.mode === "edit" ? "Fix punch" : "Add missed punch"}</DialogTitle>
          <DialogDescription>{props.staffName}. Changes are saved to the audit log and reopen this timesheet for approval.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="p-in">Clock in</Label>
              <Input id="p-in" type="datetime-local" value={inAt} onChange={(e) => setInAt(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="p-out">Clock out</Label>
              <Input id="p-out" type="datetime-local" value={outAt} onChange={(e) => setOutAt(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="p-break">Unpaid break (minutes)</Label>
            <Input id="p-break" inputMode="numeric" value={breakMins} onChange={(e) => setBreakMins(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="p-reason">Reason</Label>
            <Input id="p-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Forgot to clock out, confirmed with charge nurse" />
          </div>
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          {punch ? <Button variant="ghost" className="text-destructive cursor-pointer" onClick={remove} disabled={busy}>Remove punch</Button> : <span />}
          <div className="flex gap-2">
            <Button variant="ghost" onClick={props.onClose} className="cursor-pointer">Cancel</Button>
            <Button onClick={submit} disabled={busy} className="cursor-pointer">{busy && <Spinner />}Save</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
