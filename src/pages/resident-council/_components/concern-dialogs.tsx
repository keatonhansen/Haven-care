import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { CATEGORY_LABELS, CONCERN_CATEGORIES, LIMITS, STATUS_LABELS, type ConcernCategory, type ConcernStatus } from "@/convex/councilLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import type { Concern, StaffOption } from "../_lib/council.ts";

const NONE = "none";

function OwnerSelect({ staff, value, onChange, disabled }: { staff: StaffOption[]; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>Unassigned</SelectItem>
        {staff.map((s) => <SelectItem key={s._id} value={s._id}>{s.name}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

const ownerArg = (v: string) => (v === NONE ? undefined : (v as Id<"users">));

/** Log a concern raised at a meeting, with who owns it and when it's due. */
export function AddConcernDialog({ meetingId, staff, onClose }: { meetingId: Id<"council_meetings">; staff: StaffOption[]; onClose: () => void }) {
  const add = useMutation(api.council.addConcern);
  const [concern, setConcern] = useState("");
  const [category, setCategory] = useState<ConcernCategory>("care");
  const [raisedByName, setRaisedBy] = useState("");
  const [owner, setOwner] = useState(NONE);
  const [dueDate, setDue] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async (again: boolean) => {
    if (!concern.trim()) return toast.error("Describe the concern");
    setBusy(true);
    try {
      await add({ meetingId, concern, category, raisedByName: raisedByName || undefined, ownerId: ownerArg(owner), dueDate: dueDate || undefined });
      toast.success("Concern logged");
      if (again) {
        setConcern(""); setRaisedBy(""); setBusy(false);
      } else onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't log the concern"));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Log a concern</DialogTitle>
          <DialogDescription>It stays on future agendas until it's resolved with a response.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="c-text">Concern</Label>
            <Textarea id="c-text" rows={3} maxLength={LIMITS.concern} placeholder="Dinner is often served lukewarm" value={concern} onChange={(e) => setConcern(e.target.value)} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Category</Label>
              <Select value={category} onValueChange={(v) => setCategory(v as ConcernCategory)}>
                <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
                <SelectContent>{CONCERN_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{CATEGORY_LABELS[c]}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="c-by">Raised by <span className="text-muted-foreground font-normal">(optional)</span></Label>
              <Input id="c-by" maxLength={LIMITS.raisedBy} placeholder="Council president" value={raisedByName} onChange={(e) => setRaisedBy(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Owner</Label>
              <OwnerSelect staff={staff} value={owner} onChange={setOwner} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="c-due">Due date</Label>
              <Input id="c-due" type="date" value={dueDate} onChange={(e) => setDue(e.target.value)} />
            </div>
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button variant="secondary" disabled={busy} onClick={() => save(true)} className="cursor-pointer">Save and add another</Button>
          <Button disabled={busy} onClick={() => save(false)} className="cursor-pointer">{busy && <Spinner />}Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Owner, due date, status, and the response given back to the council. */
export function FollowUpDialog({ concern, staff, canManage, onClose }: { concern: Concern; staff: StaffOption[]; canManage: boolean; onClose: () => void }) {
  const update = useMutation(api.council.updateConcern);
  const [owner, setOwner] = useState<string>(concern.ownerId ?? NONE);
  const [dueDate, setDue] = useState(concern.dueDate ?? "");
  const [status, setStatus] = useState<ConcernStatus>(concern.status === "open" ? "in_progress" : concern.status);
  const [response, setResponse] = useState(concern.response ?? "");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (status === "resolved" && !response.trim()) return toast.error("Write the follow-up response for the council");
    setBusy(true);
    try {
      await update({ id: concern._id, ownerId: ownerArg(owner), dueDate: dueDate || undefined, status, response: response || undefined });
      toast.success(status === "resolved" ? "Concern resolved" : "Follow-up saved");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the follow-up"));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Follow up</DialogTitle>
          <DialogDescription className="line-clamp-3">{concern.concern}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Owner</Label>
              <OwnerSelect staff={staff} value={owner} onChange={setOwner} disabled={!canManage} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="f-due">Due date</Label>
              <Input id="f-due" type="date" value={dueDate} disabled={!canManage} onChange={(e) => setDue(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Status</Label>
            <Select value={status} onValueChange={(v) => setStatus(v as ConcernStatus)}>
              <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(Object.keys(STATUS_LABELS) as ConcernStatus[]).map((s) => <SelectItem key={s} value={s}>{STATUS_LABELS[s]}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="f-resp">Response to the council</Label>
            <Textarea id="f-resp" rows={4} maxLength={LIMITS.response} placeholder="Kitchen now uses warmed plates and serves each table as it's plated." value={response} onChange={(e) => setResponse(e.target.value)} />
            <p className="text-xs text-muted-foreground">Required to resolve. It's read back at the next meeting.</p>
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={save} disabled={busy} className="cursor-pointer">{busy && <Spinner />}Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
