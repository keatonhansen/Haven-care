import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { plural } from "@/lib/plural.ts";
import { CheckCircle2, PackageCheck, Plus } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { DISPOSITIONS, dispositionMissing, type Disposition } from "@/convex/medOversightLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import Choice from "../state-assessment/choice.tsx";

function ReturnDialog({ leadId, med, defaultReceiver, onClose }: {
  leadId: Id<"leads">; med: Doc<"medications"> | null; defaultReceiver: string; onClose: () => void;
}) {
  const record = useMutation(api.medOversight.recordDisposition);
  const [name, setName] = useState(med ? `${med.name} ${med.dose}` : "");
  const [qty, setQty] = useState(med?.dosesRemaining !== undefined ? plural(med.dosesRemaining, "dose") : "");
  const [disposition, setDisposition] = useState<Disposition>("returned_to_family");
  const [receiver, setReceiver] = useState(defaultReceiver);
  const [witness, setWitness] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const missing = dispositionMissing({ disposition, quantity: qty, receivedBy: receiver, witnessName: witness, isControlled: !!med?.isControlled });
  const needsWitness = disposition === "destroyed" || !!med?.isControlled;

  const save = async () => {
    setBusy(true);
    try {
      await record({
        leadId, medicationId: med?._id, medName: name, quantity: qty, disposition,
        receivedBy: disposition === "destroyed" ? undefined : receiver, witnessName: witness || undefined, notes: notes || undefined,
      });
      toast.success("Medication return recorded");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Medication return</DialogTitle>
          <DialogDescription>{med?.isControlled ? "Controlled substance: a witness is required." : "Record where this medication went."}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid gap-3 grid-cols-[1fr_8rem]">
            <div className="space-y-1.5">
              <Label htmlFor="rt-name">Medication</Label>
              <Input id="rt-name" value={name} disabled={!!med} onChange={(e) => setName(e.target.value)} placeholder="Lisinopril 10 mg" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rt-qty">Quantity</Label>
              <Input id="rt-qty" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="24 tablets" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>What happened to it</Label>
            <Choice label="Disposition" options={DISPOSITIONS} value={disposition} onChange={setDisposition} />
          </div>
          {disposition !== "destroyed" && (
            <div className="space-y-1.5">
              <Label htmlFor="rt-recv">Received by</Label>
              <Input id="rt-recv" value={receiver} onChange={(e) => setReceiver(e.target.value)} placeholder="Howard Carlson (niece)" />
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="rt-wit">Witness{needsWitness ? "" : " (optional)"}</Label>
            <Input id="rt-wit" value={witness} onChange={(e) => setWitness(e.target.value)} placeholder="Sam Lee, RN" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rt-notes">Notes (optional)</Label>
            <Textarea id="rt-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Sealed bubble pack, card #4471" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button disabled={missing.length > 0 || !name.trim() || busy} onClick={save} className="cursor-pointer">{busy && <Spinner />}Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Discharge: account for every medication on hand (R432-270-19). */
export default function MedReturnsCard({ leadId, poaName }: { leadId: Id<"leads">; poaName: string }) {
  const [today] = useState(todayLocal);
  const data = useQuery(api.medOversight.forResident, { leadId, today });
  const [open, setOpen] = useState<{ med: Doc<"medications"> | null } | null>(null);

  if (data === undefined) return <Skeleton className="h-32 w-full rounded-xl" />;
  if (data === null) return null;
  const remaining = data.activeMeds;
  const done = remaining.length === 0 && data.dispositions.length > 0;

  return (
    <Card className="py-4">
      <CardContent className="px-4 space-y-3">
        <div className="flex flex-wrap items-start gap-3">
          <div className="flex-1 min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold"><PackageCheck className="w-4 h-4 text-primary" />Medication return</h3>
              {done ? <Badge className="bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400">All accounted for</Badge>
                : remaining.length > 0 ? <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400">{remaining.length} still on hand</Badge> : null}
            </div>
            <p className="text-xs text-muted-foreground">Record where each medication went. Recording one takes it off the eMAR.</p>
          </div>
          <Button size="sm" variant="ghost" onClick={() => setOpen({ med: null })} className="cursor-pointer"><Plus className="w-4 h-4" />Other medication</Button>
        </div>

        {remaining.length > 0 && (
          <div className="rounded-lg border divide-y">
            {remaining.map((m) => (
              <div key={m._id} className="flex items-center gap-3 px-3 py-2">
                <div className="flex-1 min-w-0">
                  <p className="text-sm truncate">{m.name} <span className="text-muted-foreground">{m.dose}</span>{m.isControlled && <Badge variant="secondary" className="ml-2">Controlled</Badge>}</p>
                  {m.dosesRemaining !== undefined && <p className="text-xs text-muted-foreground">{plural(m.dosesRemaining, "dose")} on hand</p>}
                </div>
                <Button size="sm" onClick={() => setOpen({ med: m })} className="cursor-pointer shrink-0">Record</Button>
              </div>
            ))}
          </div>
        )}

        {data.dispositions.length > 0 && (
          <div className="rounded-lg border divide-y">
            {data.dispositions.map((d) => (
              <div key={d._id} className="flex items-start gap-2 px-3 py-2">
                <CheckCircle2 className="w-4 h-4 mt-0.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm">{d.medName} <span className="text-muted-foreground">· {d.quantity}</span></p>
                  <p className="text-xs text-muted-foreground">
                    {DISPOSITIONS[d.disposition]}{d.receivedBy ? ` to ${d.receivedBy}` : ""}{d.witnessName ? ` · witness ${d.witnessName}` : ""} · {d.recordedByName}, {new Date(d.recordedAt).toLocaleDateString()}
                  </p>
                  {d.notes && <p className="text-xs italic text-muted-foreground">{d.notes}</p>}
                </div>
              </div>
            ))}
          </div>
        )}
        {remaining.length === 0 && data.dispositions.length === 0 && (
          <p className="rounded-lg border border-dashed px-3 py-3 text-center text-sm text-muted-foreground">No active medications on file.</p>
        )}
      </CardContent>
      {open && <ReturnDialog key={open.med?._id ?? "other"} leadId={leadId} med={open.med} defaultReceiver={poaName} onClose={() => setOpen(null)} />}
    </Card>
  );
}
