import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { Pencil, Trash2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { ROOM_STATUS_LABELS, ROOM_TYPE_LABELS, type RoomStatus } from "@/convex/availabilityLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { STATUS_ORDER, STATUS_STYLES, addDaysLocal, type BoardRoom } from "../_lib/board.ts";
import NoticeSection from "./notice-section.tsx";

type Props = { room: BoardRoom; onClose: () => void; onEdit: () => void; canDelete: boolean };

/** Change what an apartment is doing right now: occupied, vacant, on hold or in turnover. */
export default function StatusDialog({ room, onClose, onEdit, canDelete }: Props) {
  const setStatus = useMutation(api.rooms.setStatus);
  const removeRoom = useMutation(api.rooms.removeRoom);
  const { confirm, ConfirmDialog } = useConfirm();
  const locationId = room.locationId as Id<"locations">;
  const [status, setS] = useState<RoomStatus>(room.status);
  const [resident, setResident] = useState<string>(room.currentLeadId ?? "");
  const [holdLead, setHoldLead] = useState<string>(room.holdLeadId ?? "");
  const [holdUntil, setHoldUntil] = useState(room.holdUntil ?? addDaysLocal(7));
  const [readyOn, setReadyOn] = useState(room.readyOn ?? "");
  const [busy, setBusy] = useState(false);

  const residents = useQuery(api.rooms.residentOptions, status === "occupied" ? { locationId } : "skip");
  const prospects = useQuery(api.waitlist.candidates, status === "reserved" ? { locationId } : "skip");
  // The person currently holding it isn't a "candidate" (they're already waiting), so keep them selectable
  const holdOptions = [...(room.holdLeadId && room.holdName ? [{ _id: room.holdLeadId, name: room.holdName }] : []), ...(prospects ?? [])];

  async function submit() {
    if (status === "reserved" && !holdLead) return toast.error("Pick who the apartment is held for");
    setBusy(true);
    try {
      const res = await setStatus({
        roomId: room._id,
        status,
        residentLeadId: status === "occupied" && resident ? (resident as Id<"leads">) : undefined,
        holdLeadId: status === "reserved" ? (holdLead as Id<"leads">) : undefined,
        holdUntil: status === "reserved" ? holdUntil : undefined,
        readyOn: status === "maintenance" && readyOn ? readyOn : undefined,
      });
      toast.success(res.matched > 0 ? `Saved. ${res.matched} on the waitlist match, leasing staff were notified.` : "Saved");
      onClose();
    } catch (e) {
      toast.error(errorText(e, "Couldn't update the apartment"));
    } finally {
      setBusy(false);
    }
  }

  async function del() {
    const ok = await confirm({ title: `Delete Apt ${room.roomNumber}?`, description: "It will be removed from the board.", confirmLabel: "Delete", destructive: true });
    if (!ok) return;
    try {
      await removeRoom({ id: room._id });
      toast.success("Apartment deleted");
      onClose();
    } catch (e) {
      toast.error(errorText(e, "Couldn't delete the apartment"));
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Apt {room.roomNumber}</DialogTitle>
          <DialogDescription>{[ROOM_TYPE_LABELS[room.roomType], room.wing, room.floor && `Floor ${room.floor}`].filter(Boolean).join(" · ")}</DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {STATUS_ORDER.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setS(s)}
              className={cn("rounded-lg border px-2 py-2 text-sm font-medium cursor-pointer transition-colors flex items-center gap-1.5 justify-center", status === s ? STATUS_STYLES[s].card + " ring-2 ring-ring/40" : "hover:bg-muted")}
            >
              <span className={cn("size-2 rounded-full", STATUS_STYLES[s].dot)} />
              {ROOM_STATUS_LABELS[s]}
            </button>
          ))}
        </div>

        {status === "occupied" && (
          <div className="space-y-1.5">
            <Label>Resident</Label>
            <Select value={resident || "none"} onValueChange={(v) => setResident(v === "none" ? "" : v)}>
              <SelectTrigger className="cursor-pointer"><SelectValue placeholder="Pick a resident" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Not linked</SelectItem>
                {(residents ?? []).map((r) => <SelectItem key={r._id} value={r._id}>{r.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">Moving a lead to Moved In on their record does this automatically.</p>
          </div>
        )}

        {/* Notices belong to the resident already living here, so only offer it before switching status */}
        {status === "occupied" && room.status === "occupied" && room.currentLeadId && resident === room.currentLeadId && <NoticeSection room={room} />}

        {status === "reserved" && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Held for</Label>
              <Select value={holdLead || undefined} onValueChange={setHoldLead}>
                <SelectTrigger className="cursor-pointer"><SelectValue placeholder="Pick a prospect" /></SelectTrigger>
                <SelectContent>{holdOptions.map((p) => <SelectItem key={p._id} value={p._id}>{p.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="hold">Hold until</Label>
              <Input id="hold" type="date" value={holdUntil} onChange={(e) => setHoldUntil(e.target.value)} />
            </div>
          </div>
        )}

        {status === "maintenance" && (
          <div className="space-y-1.5">
            <Label htmlFor="ready">Expected ready</Label>
            <Input id="ready" type="date" value={readyOn} onChange={(e) => setReadyOn(e.target.value)} />
            <p className="text-xs text-muted-foreground">
              Maintenance works through the{" "}
              <Link to="/turnover" className="underline underline-offset-2 text-foreground">make-ready checklist</Link>
              {room.makeReady && ` (${room.makeReady.ready ? "done" : `${room.makeReady.done} of ${room.makeReady.total} done`})`}. Set it to Vacant when it's ready to show.
            </p>
          </div>
        )}

        {status === "available" && room.status !== "available" && (
          <p className="text-sm text-muted-foreground">Leasing staff are notified if anyone on the waitlist matches this apartment.</p>
        )}

        <DialogFooter className="flex-row flex-wrap gap-2 sm:justify-between">
          <div className="flex gap-1">
            <Button variant="ghost" size="sm" onClick={onEdit}><Pencil className="size-4" />Details</Button>
            {canDelete && <Button variant="ghost" size="sm" className="text-destructive" onClick={del}><Trash2 className="size-4" />Delete</Button>}
          </div>
          <div className="flex gap-2 ml-auto">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button onClick={submit} disabled={busy}>{busy ? "Saving..." : "Save"}</Button>
          </div>
        </DialogFooter>
        {ConfirmDialog}
      </DialogContent>
    </Dialog>
  );
}
