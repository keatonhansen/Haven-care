import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";

type Candidate = { _id: Id<"users">; name: string; title: string | null; phone: string | null };

export default function DesignateDialog({ locationId, candidates, myName, onClose }: {
  locationId: Id<"locations">; candidates: Candidate[]; myName: string; onClose: () => void;
}) {
  const designate = useMutation(api.actingAdmin.designate);
  const [today] = useState(todayLocal);
  const [actingId, setActingId] = useState("");
  const [f, setF] = useState({ absentName: myName, startDate: today, endDate: today, reason: "", actingPhone: "" });
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));

  const pick = (id: string) => {
    setActingId(id);
    const c = candidates.find((x) => x._id === id);
    if (c?.phone && !f.actingPhone) set({ actingPhone: c.phone });
  };

  const save = async () => {
    setBusy(true);
    try {
      await designate({
        locationId, actingUserId: actingId as Id<"users">, today, ...f,
        reason: f.reason || undefined, actingPhone: f.actingPhone || undefined,
      });
      toast.success("Acting administrator designated");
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
        <DialogHeader>
          <DialogTitle>Designate acting administrator</DialogTitle>
          <DialogDescription>This is the written designation of who is in charge while the administrator is away. They'll be notified.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5 col-span-2">
            <Label>Acting administrator</Label>
            <Select value={actingId} onValueChange={pick}>
              <SelectTrigger className="w-full cursor-pointer"><SelectValue placeholder="Pick a staff member" /></SelectTrigger>
              <SelectContent>
                {candidates.map((c) => <SelectItem key={c._id} value={c._id}>{c.name}{c.title ? ` · ${c.title}` : ""}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5 col-span-2">
            <Label htmlFor="aa-absent">Administrator who is away</Label>
            <Input id="aa-absent" value={f.absentName} onChange={(e) => set({ absentName: e.target.value })} placeholder="John Smith" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="aa-start">From</Label>
            <Input id="aa-start" type="date" value={f.startDate} onChange={(e) => set({ startDate: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="aa-end">Through</Label>
            <Input id="aa-end" type="date" value={f.endDate} min={f.startDate} onChange={(e) => set({ endDate: e.target.value })} />
          </div>
          <div className="space-y-1.5 col-span-2">
            <Label htmlFor="aa-phone">Phone to reach them</Label>
            <Input id="aa-phone" value={f.actingPhone} onChange={(e) => set({ actingPhone: e.target.value })} placeholder="(435) 555-0123" />
          </div>
          <div className="space-y-1.5 col-span-2">
            <Label htmlFor="aa-reason">Reason</Label>
            <Textarea id="aa-reason" rows={2} value={f.reason} onChange={(e) => set({ reason: e.target.value })} placeholder="Vacation, training, medical leave" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy} className="cursor-pointer">Cancel</Button>
          <Button onClick={save} disabled={busy || !actingId || !f.absentName.trim()} className="cursor-pointer">{busy && <Spinner />}Designate</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
