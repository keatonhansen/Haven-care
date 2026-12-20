import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { ROOM_TYPE_LABELS } from "@/convex/availabilityLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import type { BoardRoom } from "../_lib/board.ts";

type RoomType = "private" | "semi_private" | "studio" | "one_bedroom";

/** Add or edit an apartment's details. Status changes live in StatusDialog. */
export default function RoomDialog({ open, onClose, room, locationId }: { open: boolean; onClose: () => void; room: BoardRoom | null; locationId: Id<"locations"> }) {
  const save = useMutation(api.rooms.saveRoom);
  const [form, setForm] = useState({
    roomNumber: room?.roomNumber ?? "",
    wing: room?.wing ?? "",
    floor: room?.floor ?? "",
    roomType: (room?.roomType ?? "private") as RoomType,
    notes: room?.notes ?? "",
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  async function submit() {
    if (!form.roomNumber.trim()) return toast.error("Enter an apartment number");
    setBusy(true);
    try {
      await save({ id: room?._id, locationId, ...form });
      toast.success(room ? "Apartment updated" : "Apartment added");
      onClose();
    } catch (e) {
      toast.error(errorText(e, "Couldn't save the apartment"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{room ? `Edit Apt ${room.roomNumber}` : "Add apartment"}</DialogTitle></DialogHeader>
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="rn">Apartment number</Label>
            <Input id="rn" value={form.roomNumber} onChange={(e) => set("roomNumber", e.target.value)} placeholder="114" />
          </div>
          <div className="space-y-1.5">
            <Label>Type</Label>
            <Select value={form.roomType} onValueChange={(v) => set("roomType", v)}>
              <SelectTrigger className="cursor-pointer"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(ROOM_TYPE_LABELS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wing">Wing</Label>
            <Input id="wing" value={form.wing} onChange={(e) => set("wing", e.target.value)} placeholder="Assisted Living" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="floor">Floor</Label>
            <Input id="floor" value={form.floor} onChange={(e) => set("floor", e.target.value)} placeholder="1" />
          </div>
          <div className="space-y-1.5 col-span-2">
            <Label htmlFor="notes">Notes</Label>
            <Input id="notes" value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Corner unit, walk-in shower" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={busy}>{busy ? "Saving..." : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
