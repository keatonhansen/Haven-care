import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { CalendarClock, X } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { noticeError } from "@/convex/availabilityLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { dateLabel } from "@/pages/training/_lib/status.ts";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import { addDaysLocal, noticeText, type BoardRoom } from "../_lib/board.ts";

/** Record, change or withdraw the current resident's move-out notice. */
export default function NoticeSection({ room }: { room: BoardRoom }) {
  const giveNotice = useMutation(api.rooms.giveNotice);
  const withdraw = useMutation(api.rooms.withdrawNotice);
  const [editing, setEditing] = useState(false);
  const [givenOn, setGivenOn] = useState(room.noticeGivenOn ?? todayLocal());
  const [moveOut, setMoveOut] = useState(room.plannedMoveOut ?? addDaysLocal(30));
  const [busy, setBusy] = useState(false);
  const has = !!room.plannedMoveOut;

  async function save() {
    const err = noticeError(givenOn, moveOut);
    if (err) return toast.error(err);
    setBusy(true);
    try {
      const res = await giveNotice({ roomId: room._id, noticeGivenOn: givenOn, plannedMoveOut: moveOut });
      toast.success(res.matched > 0 ? `Notice saved. ${res.matched} on the waitlist match, leasing staff were notified.` : "Notice saved");
      setEditing(false);
    } catch (e) {
      toast.error(errorText(e, "Couldn't save the notice"));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await withdraw({ roomId: room._id });
      toast.success("Notice withdrawn");
    } catch (e) {
      toast.error(errorText(e, "Couldn't withdraw the notice"));
    } finally {
      setBusy(false);
    }
  }

  if (!editing) {
    return has ? (
      <div className="rounded-lg border border-violet-300 bg-violet-50 dark:border-violet-800 dark:bg-violet-950/30 p-3 space-y-2">
        <div className="flex items-start gap-2">
          <CalendarClock className="size-4 text-violet-700 dark:text-violet-300 shrink-0 mt-0.5" />
          <div className="text-sm min-w-0">
            <p className="font-medium">Moving out {dateLabel(room.plannedMoveOut)} <span className="text-muted-foreground font-normal">({noticeText(room.noticeDaysLeft)})</span></p>
            <p className="text-xs text-muted-foreground">Notice given {dateLabel(room.noticeGivenOn)}{room.nextInLine ? ` · Next in line: ${room.nextInLine}` : room.matchCount === 0 ? " · No one on the waitlist matches yet" : ""}</p>
          </div>
        </div>
        <div className="flex gap-2 justify-end">
          <Button variant="ghost" size="sm" onClick={remove} disabled={busy}><X className="size-4" />Withdraw</Button>
          <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>Change dates</Button>
        </div>
      </div>
    ) : (
      <Button variant="secondary" size="sm" className="w-full" onClick={() => setEditing(true)}><CalendarClock className="size-4" />Record move-out notice</Button>
    );
  }

  return (
    <div className="rounded-lg border p-3 space-y-3">
      <p className="text-sm font-medium">Move-out notice</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="notice-given">Notice given</Label>
          <Input id="notice-given" type="date" value={givenOn} onChange={(e) => setGivenOn(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="notice-out">Planned move-out</Label>
          <Input id="notice-out" type="date" value={moveOut} onChange={(e) => setMoveOut(e.target.value)} />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">The apartment stays occupied until the resident is moved out on their record. Leasing staff hear about waitlist matches now so they can line someone up.</p>
      <div className="flex gap-2 justify-end">
        <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>Cancel</Button>
        <Button size="sm" onClick={save} disabled={busy}>{busy ? "Saving..." : "Save notice"}</Button>
      </div>
    </div>
  );
}
