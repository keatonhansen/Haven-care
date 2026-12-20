import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { PersonKind } from "@/convex/scanInboxLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { groupTargets, targetsFor, type Person } from "../_lib/inbox.ts";

type Props = {
  open: boolean;
  onClose: () => void;
  locationId: Id<"locations">;
  staff: Person[];
  residents: Person[];
  canFileStaff: boolean;
};

const EMPTY = { personKind: "resident" as PersonKind, personId: "", target: "", fromWhom: "", dueDate: "", notes: "" };

/** Marks a document as "waiting to receive" so its arrival raises an alert. */
export default function AwaitedDialog({ open, onClose, locationId, staff, residents, canFileStaff }: Props) {
  const add = useMutation(api.scanAlerts.addAwaited);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<typeof EMPTY>) => setForm((f) => ({ ...f, ...patch }));
  const people = form.personKind === "staff" ? staff : residents;
  const ready = !!form.personId && !!form.target;

  const close = () => { setForm(EMPTY); onClose(); };

  const save = async () => {
    setSaving(true);
    try {
      await add({
        locationId,
        personKind: form.personKind,
        userId: form.personKind === "staff" ? (form.personId as Id<"users">) : undefined,
        leadId: form.personKind === "resident" ? (form.personId as Id<"leads">) : undefined,
        target: form.target,
        fromWhom: form.fromWhom || undefined,
        dueDate: form.dueDate || undefined,
        notes: form.notes || undefined,
      });
      toast.success("Added. You'll get an alert when it comes in.");
      close();
    } catch (err) {
      toast.error(errorText(err, "Couldn't add it"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Waiting for a document</DialogTitle>
          <DialogDescription>When a scan or fax that matches comes in, the right staff get an alert.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          {canFileStaff && (
            <div className="space-y-1.5">
              <Label>Who is it for</Label>
              <Select value={form.personKind} onValueChange={(k) => set({ personKind: k as PersonKind, personId: "", target: "" })}>
                <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="resident">A resident</SelectItem>
                  <SelectItem value="staff">A staff member</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1.5">
            <Label>{form.personKind === "staff" ? "Staff member" : "Resident"}</Label>
            <Select value={form.personId || undefined} onValueChange={(id) => set({ personId: id })}>
              <SelectTrigger className="w-full cursor-pointer"><SelectValue placeholder="Pick a person" /></SelectTrigger>
              <SelectContent>{people.map((p) => <SelectItem key={p._id} value={p._id}>{p.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Document</Label>
            <Select value={form.target || undefined} onValueChange={(t) => set({ target: t })}>
              <SelectTrigger className="w-full cursor-pointer"><SelectValue placeholder="Pick a document type" /></SelectTrigger>
              <SelectContent>
                {groupTargets(targetsFor(form.personKind)).map(([group, items]) => (
                  <SelectGroup key={group}>
                    <SelectLabel>{group}</SelectLabel>
                    {items.map((t) => <SelectItem key={t.key} value={t.key}>{t.label}</SelectItem>)}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>From</Label>
              <Input value={form.fromWhom} onChange={(e) => set({ fromWhom: e.target.value })} placeholder="Dr. Patel's office" />
            </div>
            <div className="space-y-1.5">
              <Label>Expected by</Label>
              <Input type="date" value={form.dueDate} onChange={(e) => set({ dueDate: e.target.value })} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Notes</Label>
            <Textarea rows={2} value={form.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Requested by fax on Monday" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={close} className="cursor-pointer">Cancel</Button>
          <Button onClick={() => void save()} disabled={!ready || saving} className="cursor-pointer">
            {saving && <Loader2 className="animate-spin" />}Add
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
