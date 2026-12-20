import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { format, formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { AlertOctagon, CheckCircle2, Lock } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { cn } from "@/lib/utils.ts";
import { errorMessage } from "@/lib/physician-orders.ts";
import { SHIFT_LABELS, currentShift, type Shift } from "@/lib/med-safety.ts";

type ControlledMed = FunctionReturnType<typeof api.medSafety.listControlled>[number];
type Discrepancy = FunctionReturnType<typeof api.medSafety.listDiscrepancies>[number];

function CountDialog({ med, onClose }: { med: ControlledMed | null; onClose: () => void }) {
  const record = useMutation(api.medSafety.recordCount);
  const [shift, setShift] = useState<Shift>(() => currentShift(new Date()));
  const [count, setCount] = useState("");
  const [witness, setWitness] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const num = count.trim() ? Number(count) : null;
  const invalid = num !== null && (!Number.isInteger(num) || num < 0);
  const expected = med?.dosesRemaining;
  const mismatch = num !== null && !invalid && expected !== null && expected !== undefined && num !== expected;

  const close = () => { setCount(""); setWitness(""); setNote(""); onClose(); };

  const save = async () => {
    if (!med || num === null) return;
    setSaving(true);
    try {
      const res = await record({ medicationId: med.medicationId, shift, actualCount: num, witnessName: witness, note: note.trim() || undefined });
      if (res.isDiscrepancy) toast.error(`Discrepancy flagged: expected ${res.expectedCount}, counted ${num}`);
      else toast.success("Count matches");
      close();
    } catch (err) {
      toast.error(errorMessage(err, "Could not save count"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={!!med} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Shift Count</DialogTitle>
          <DialogDescription>{med?.medName} {med?.dose} for {med?.residentName}. Count what is physically on hand.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Shift</Label>
            <Select value={shift} onValueChange={(v) => setShift(v as Shift)}>
              <SelectTrigger className="cursor-pointer"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(Object.keys(SHIFT_LABELS) as Shift[]).map((s) => <SelectItem key={s} value={s}>{SHIFT_LABELS[s]}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Counted on hand *</Label>
            <Input type="number" min={0} placeholder="18" value={count} onChange={(e) => setCount(e.target.value)} autoFocus />
            {/* Blind count: expected only revealed once a number is entered */}
            {mismatch && (
              <p className="text-xs text-red-700 dark:text-red-400">Does not match the expected count. Recount, or explain below.</p>
            )}
            {invalid && <p className="text-xs text-destructive">Enter a whole number.</p>}
            {expected === null && <p className="text-xs text-muted-foreground">This first count sets the starting supply.</p>}
          </div>
          <div className="space-y-1.5">
            <Label>Witness *</Label>
            <Input placeholder="Sam Lee, RN" value={witness} onChange={(e) => setWitness(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>{mismatch ? "Explanation *" : "Note (optional)"}</Label>
            <Textarea rows={2} placeholder="Tablet dropped and wasted with witness" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={close}>Cancel</Button>
          <Button onClick={save} disabled={saving || num === null || invalid || !witness.trim() || (mismatch && !note.trim())}>
            {saving ? "Saving..." : "Save Count"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ResolveDialog({ item, onClose }: { item: Discrepancy | null; onClose: () => void }) {
  const resolve = useMutation(api.medSafety.resolveDiscrepancy);
  const [note, setNote] = useState("");
  const [accept, setAccept] = useState(true);
  const close = () => { setNote(""); setAccept(true); onClose(); };

  const save = async () => {
    if (!item) return;
    try {
      await resolve({ id: item._id, resolutionNote: note, acceptActualCount: accept });
      toast.success("Discrepancy resolved");
      close();
    } catch (err) {
      toast.error(errorMessage(err, "Could not resolve"));
    }
  };

  return (
    <Dialog open={!!item} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Resolve Discrepancy</DialogTitle>
          <DialogDescription>
            {item?.medName} for {item?.residentName}: expected {item?.expectedCount}, counted {item?.actualCount}.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label>Investigation outcome *</Label>
          <Textarea rows={3} placeholder="Reviewed with both staff. Wasted dose was not documented." value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <label className="flex items-start gap-2 text-sm cursor-pointer">
          <Checkbox checked={accept} onCheckedChange={(c) => setAccept(c === true)} className="mt-0.5" />
          <span>Correct the on-hand supply to the physical count ({item?.actualCount})</span>
        </label>
        <DialogFooter>
          <Button variant="ghost" onClick={close}>Cancel</Button>
          <Button onClick={save} disabled={!note.trim()}>Resolve</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function ControlledCounts() {
  const meds = useQuery(api.medSafety.listControlled, {});
  const discrepancies = useQuery(api.medSafety.listDiscrepancies, {});
  const [counting, setCounting] = useState<ControlledMed | null>(null);
  const [resolving, setResolving] = useState<Discrepancy | null>(null);

  if (meds === undefined || discrepancies === undefined) {
    return <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}</div>;
  }

  const open = discrepancies.filter((d) => d.status === "discrepancy");
  const resolved = discrepancies.filter((d) => d.status === "resolved");
  const shift = currentShift(new Date());

  return (
    <div className="space-y-6">
      {open.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-red-700 dark:text-red-400 flex items-center gap-1.5">
            <AlertOctagon className="w-4 h-4" /> Open discrepancies
          </h3>
          <div className="border border-red-300 dark:border-red-900 rounded-xl bg-card divide-y overflow-hidden">
            {open.map((d) => (
              <div key={d._id} className="flex flex-col sm:flex-row sm:items-center gap-3 px-4 py-3">
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-sm truncate">{d.medName} · {d.residentName}</p>
                  <p className="text-xs text-muted-foreground">
                    Expected {d.expectedCount}, counted <span className="font-semibold text-red-700 dark:text-red-400">{d.actualCount}</span>
                    {" "}· {d.countedByName} with {d.witnessName} · {formatDistanceToNow(new Date(d.countedAt), { addSuffix: true })}
                  </p>
                  {d.note && <p className="text-xs italic text-muted-foreground mt-0.5">{d.note}</p>}
                </div>
                <Button size="sm" className="cursor-pointer shrink-0" onClick={() => setResolving(d)}>Resolve</Button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-2">
        <h3 className="text-sm font-medium text-muted-foreground">Controlled medications · {SHIFT_LABELS[shift]} shift</h3>
        {meds.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><Lock /></EmptyMedia>
              <EmptyTitle>No controlled medications</EmptyTitle>
              <EmptyDescription>Mark a medication as controlled from the resident's Medications tab to start shift counts.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="border rounded-xl bg-card divide-y overflow-hidden">
            {meds.map((m) => {
              const counted = m.lastCount?.shift === shift && Date.now() - new Date(m.lastCount.countedAt).getTime() < 9 * 3600_000;
              return (
                <div key={m.medicationId} className="flex items-center gap-3 px-4 py-3">
                  <Lock className="w-4 h-4 text-muted-foreground shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm truncate">{m.medName} <span className="font-normal text-muted-foreground">{m.dose}</span></p>
                    <p className="text-xs text-muted-foreground truncate">
                      {m.residentName}{m.unitNumber ? ` · Unit ${m.unitNumber}` : ""}
                      {m.lastCount ? ` · last count ${format(new Date(m.lastCount.countedAt), "MMM d, h:mm a")}` : " · never counted"}
                    </p>
                  </div>
                  {counted ? (
                    <Badge className={cn("gap-1", m.lastCount?.status === "discrepancy"
                      ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
                      : "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300")}
                    >
                      <CheckCircle2 className="w-3 h-3" /> Counted
                    </Badge>
                  ) : (
                    <Button size="sm" className="cursor-pointer shrink-0" onClick={() => setCounting(m)}>Count</Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {resolved.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium text-muted-foreground">Recently resolved</h3>
          <div className="border rounded-xl bg-card divide-y overflow-hidden">
            {resolved.map((d) => (
              <div key={d._id} className="px-4 py-3">
                <p className="text-sm font-medium truncate">{d.medName} · {d.residentName}</p>
                <p className="text-xs text-muted-foreground">
                  Expected {d.expectedCount}, counted {d.actualCount} · resolved by {d.resolvedByName ?? "staff"}
                  {d.resolvedAt ? ` ${formatDistanceToNow(new Date(d.resolvedAt), { addSuffix: true })}` : ""}
                </p>
                {d.resolutionNote && <p className="text-xs italic text-muted-foreground mt-0.5">{d.resolutionNote}</p>}
              </div>
            ))}
          </div>
        </div>
      )}

      <CountDialog med={counting} onClose={() => setCounting(null)} />
      <ResolveDialog item={resolving} onClose={() => setResolving(null)} />
    </div>
  );
}
