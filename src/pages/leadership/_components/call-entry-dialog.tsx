import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { CallSection } from "@/convex/callListLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

export type CallEntry = {
  _id: Id<"call_list_entries">; section: CallSection; name: string; role: string | null; phone: string;
  altPhone: string | null; notes: string | null; userId: Id<"users"> | null;
};
type Staff = { _id: Id<"users">; name: string; title: string | null; phone: string | null };

/** Add or edit one call list entry. Staff entries can be filled from the directory. */
export default function CallEntryDialog({ locationId, section, entry, staff, onClose }: {
  locationId: Id<"locations">; section: CallSection; entry: CallEntry | null; staff: Staff[]; onClose: () => void;
}) {
  const add = useMutation(api.callList.add);
  const update = useMutation(api.callList.update);
  const [f, setF] = useState({
    name: entry?.name ?? "", role: entry?.role ?? "", phone: entry?.phone ?? "", altPhone: entry?.altPhone ?? "", notes: entry?.notes ?? "",
  });
  const [userId, setUserId] = useState<string>(entry?.userId ?? "none");
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));

  const pickStaff = (id: string) => {
    setUserId(id);
    const s = staff.find((x) => x._id === id);
    if (s) set({ name: s.name, role: s.title ?? f.role, phone: s.phone ?? f.phone });
  };

  const save = async () => {
    const body = {
      section, name: f.name, phone: f.phone, role: f.role || undefined, altPhone: f.altPhone || undefined, notes: f.notes || undefined,
      userId: userId === "none" ? undefined : (userId as Id<"users">),
    };
    setBusy(true);
    try {
      if (entry) await update({ id: entry._id, ...body });
      else await add({ locationId, ...body });
      toast.success(entry ? "Saved" : "Added to the call list");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>{entry ? "Edit contact" : section === "staff" ? "Add to staff call tree" : "Add posted number"}</DialogTitle></DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          {section === "staff" && !entry && staff.length > 0 && (
            <div className="space-y-1.5 col-span-2">
              <Label>From the staff directory</Label>
              <Select value={userId} onValueChange={pickStaff}>
                <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Someone else</SelectItem>
                  {staff.map((s) => <SelectItem key={s._id} value={s._id}>{s.name}{s.title ? ` · ${s.title}` : ""}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1.5 col-span-2">
            <Label htmlFor="cl-name">Name</Label>
            <Input id="cl-name" value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder={section === "staff" ? "Jane Smith" : "Dixie Regional Medical Center"} />
          </div>
          <div className="space-y-1.5 col-span-2">
            <Label htmlFor="cl-role">{section === "staff" ? "Role" : "What for"}</Label>
            <Input id="cl-role" value={f.role} onChange={(e) => set({ role: e.target.value })} placeholder={section === "staff" ? "Director of Nursing" : "Nearest ER"} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cl-phone">Phone</Label>
            <Input id="cl-phone" type="tel" value={f.phone} onChange={(e) => set({ phone: e.target.value })} placeholder="(435) 555-0123" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cl-alt">Other phone</Label>
            <Input id="cl-alt" type="tel" value={f.altPhone} onChange={(e) => set({ altPhone: e.target.value })} />
          </div>
          <div className="space-y-1.5 col-span-2">
            <Label htmlFor="cl-notes">Notes</Label>
            <Input id="cl-notes" value={f.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Text first after 10 pm" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy} className="cursor-pointer">Cancel</Button>
          <Button onClick={save} disabled={busy || !f.name.trim() || !f.phone.trim()} className="cursor-pointer">{busy && <Spinner />}Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
