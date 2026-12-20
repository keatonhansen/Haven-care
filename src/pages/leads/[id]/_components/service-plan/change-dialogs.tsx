import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText, fromLocalInput, toLocalInput } from "@/pages/time-clock/_lib/format.ts";
import Choice from "../state-assessment/choice.tsx";

const METHODS = { phone: "Phone", in_person: "In person", email: "Email", text: "Text" } as const;
type Method = keyof typeof METHODS;

function useSubmit(fallback: string, onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const submit = async (fn: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try { await fn(); toast.success(success); onDone(); } catch (err) { toast.error(errorText(err, fallback)); } finally { setBusy(false); }
  };
  return { busy, submit };
}

export function LogChangeDialog({ leadId, defaultStaff, defaultPosition, onClose }: {
  leadId: Id<"leads">; defaultStaff: string; defaultPosition: string; onClose: () => void;
}) {
  const log = useMutation(api.servicePlans.logChange);
  const [observed, setObserved] = useState(() => toLocalInput(new Date().toISOString()));
  const [change, setChange] = useState("");
  const [intervention, setIntervention] = useState("");
  const [staff, setStaff] = useState(defaultStaff);
  const [position, setPosition] = useState(defaultPosition);
  const { busy, submit } = useSubmit("Couldn't log the change", onClose);
  const observedIso = fromLocalInput(observed);
  const ready = observedIso && change.trim() && intervention.trim() && staff.trim() && position.trim();

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Log significant change</DialogTitle>
          <DialogDescription>The responsible party must be told within 24 hours. A reassessment and service plan update will be due within 7 days.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="sc-when">When it was noticed</Label>
            <Input id="sc-when" type="datetime-local" value={observed} onChange={(e) => setObserved(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sc-change">Significant change or concern</Label>
            <Textarea id="sc-change" rows={3} value={change} onChange={(e) => setChange(e.target.value)} placeholder="New confusion at night, unsteady when transferring, refusing meals..." />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sc-int">Intervention</Label>
            <Textarea id="sc-int" rows={2} value={intervention} onChange={(e) => setIntervention(e.target.value)} placeholder="Notified RN, increased checks to every 2 hours, called physician" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sc-staff">Staff name</Label>
              <Input id="sc-staff" value={staff} onChange={(e) => setStaff(e.target.value)} placeholder="Jane Smith" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sc-pos">Position</Label>
              <Input id="sc-pos" value={position} onChange={(e) => setPosition(e.target.value)} placeholder="CNA" />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button disabled={!ready || busy} className="cursor-pointer"
            onClick={() => observedIso && submit(() => log({
              leadId, observedAt: observedIso, observedDate: observed.slice(0, 10), change, intervention, staffName: staff, staffPosition: position,
            }), "Change logged. Reassessment and service plan are now due within 7 days.")}>
            {busy && <Spinner />}Log change
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function NoticeDialog({ id, observedAt, defaultName, onClose }: {
  id: Id<"significant_changes">; observedAt: string; defaultName: string; onClose: () => void;
}) {
  const record = useMutation(api.servicePlans.recordNotice);
  const [when, setWhen] = useState(() => toLocalInput(new Date().toISOString()));
  const [name, setName] = useState(defaultName);
  const [method, setMethod] = useState<Method>("phone");
  const { busy, submit } = useSubmit("Couldn't record the notice", onClose);
  const iso = fromLocalInput(when);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Responsible party notified</DialogTitle>
          <DialogDescription>Change noticed {new Date(observedAt).toLocaleString()}.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="rp-name">Who was told</Label>
            <Input id="rp-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="John Smith (son, POA)" />
          </div>
          <div className="space-y-1.5">
            <Label>How</Label>
            <Choice label="How" options={METHODS} value={method} onChange={setMethod} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rp-when">When</Label>
            <Input id="rp-when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button disabled={!iso || !name.trim() || busy} className="cursor-pointer"
            onClick={() => iso && submit(() => record({ id, notifiedAt: iso, notifiedName: name, notifiedMethod: method }), "Notice recorded")}>
            {busy && <Spinner />}Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RnSignDialog({ id, defaultName, onClose }: { id: Id<"significant_changes">; defaultName: string; onClose: () => void }) {
  const sign = useMutation(api.servicePlans.rnSign);
  const [name, setName] = useState(defaultName);
  const { busy, submit } = useSubmit("Couldn't sign", onClose);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>RN signature</DialogTitle>
          <DialogDescription>Confirms you reviewed this change and the intervention.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="rn-name">Full name</Label>
          <Input id="rn-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Smith, RN" />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button disabled={!name.trim() || busy} className="cursor-pointer" onClick={() => submit(() => sign({ id, rnName: name }), "Signed")}>
            {busy && <Spinner />}Sign
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
