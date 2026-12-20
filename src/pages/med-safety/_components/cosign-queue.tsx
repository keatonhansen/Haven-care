import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { CheckCircle2, PenLine, ShieldCheck } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { CosignRow } from "@/convex/medOversight.ts";
import { cosignDeadline, cosignState, describeDeadline } from "@/convex/medOversightLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { useNow } from "@/pages/time-clock/_lib/use-now.ts";

const STATE_STYLES = {
  pending: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400",
  overdue: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
  signed: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400",
  signed_late: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400",
} as const;

const ACTION_LABELS = { added: "Added", changed: "Changed", discontinued: "Stopped", restarted: "Restarted" } as const;

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export function CosignDialog({ ids, defaultName, onClose }: { ids: Id<"med_cosigns">[]; defaultName: string; onClose: (signed: boolean) => void }) {
  const sign = useMutation(api.medOversight.cosign);
  const [name, setName] = useState(defaultName);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await sign({ ids, signerName: name, note: note.trim() || undefined });
      toast.success(ids.length === 1 ? "Co-signed" : `${ids.length} entries co-signed`);
      onClose(true);
    } catch (err) {
      toast.error(errorText(err, "Couldn't co-sign"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Nurse co-sign</DialogTitle>
          <DialogDescription>
            You confirm {ids.length === 1 ? "this medication entry matches" : `these ${ids.length} medication entries match`} the physician order.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="cs-name">Full name and credential</Label>
            <Input id="cs-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Smith, RN" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cs-note">Note (optional)</Label>
            <Textarea id="cs-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Verified against order dated 10/20" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onClose(false)} className="cursor-pointer">Cancel</Button>
          <Button disabled={!name.trim() || busy} onClick={save} className="cursor-pointer">{busy ? <Spinner /> : <PenLine className="w-4 h-4" />}Co-sign</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CosignItem({ row, now, selectable, selected, onToggle }: {
  row: CosignRow; now: number; selectable: boolean; selected: boolean; onToggle: () => void;
}) {
  const state = cosignState(row.enteredAt, row.signedAt ?? null, now);
  const label = state === "pending" || state === "overdue" ? describeDeadline(cosignDeadline(row.enteredAt), now) : state === "signed" ? "Signed on time" : "Signed late";
  return (
    <div className={cn("flex items-start gap-3 px-4 py-3", selected && "bg-accent/40")}>
      {selectable && <Checkbox checked={selected} onCheckedChange={onToggle} className="mt-1 cursor-pointer" aria-label={`Select ${row.medName}`} />}
      <div className="flex-1 min-w-0 space-y-0.5">
        <p className="text-sm font-medium">
          <span className="text-muted-foreground font-normal">{ACTION_LABELS[row.action]}:</span> {row.medName}
          <span className="font-normal text-muted-foreground"> · {row.residentName}{row.unitNumber ? `, Unit ${row.unitNumber}` : ""}</span>
        </p>
        <p className="text-xs text-muted-foreground break-words">{row.summary}</p>
        <p className="text-xs text-muted-foreground">
          Entered by {row.enteredByName} {when(row.enteredAt)}
          {row.signerName && row.signedAt ? ` · co-signed by ${row.signerName} ${when(row.signedAt)}` : ""}
        </p>
      </div>
      <Badge className={cn("shrink-0", STATE_STYLES[state])}>{label}</Badge>
    </div>
  );
}

/** Medication entries by med techs and other staff awaiting a nurse's co-sign. */
export default function CosignQueue({ myName }: { myName: string }) {
  const data = useQuery(api.medOversight.listCosigns, {});
  const now = useNow(60_000);
  const [selected, setSelected] = useState<Set<Id<"med_cosigns">>>(new Set());
  const [signing, setSigning] = useState<Id<"med_cosigns">[] | null>(null);
  const me = useQuery(api.users.getCurrentUser);

  if (data === undefined) return <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}</div>;
  if (data === null) return null;
  // You can't co-sign your own entry, so those aren't selectable
  const signable = data.pending.filter((r) => data.canSign && r.enteredBy !== me?._id);
  const toggle = (id: Id<"med_cosigns">) => setSelected((s) => {
    const next = new Set(s);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const overdue = data.pending.filter((r) => cosignState(r.enteredAt, null, now) === "overdue").length;

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold">Waiting for co-sign</h3>
          {overdue > 0 && <Badge className={STATE_STYLES.overdue}>{overdue} past 72 hours</Badge>}
          <div className="flex-1" />
          {signable.length > 0 && (
            <>
              <Button size="sm" variant="ghost" className="cursor-pointer"
                onClick={() => setSelected(selected.size === signable.length ? new Set() : new Set(signable.map((r) => r._id)))}>
                {selected.size === signable.length ? "Clear" : "Select all"}
              </Button>
              <Button size="sm" disabled={selected.size === 0} onClick={() => setSigning([...selected])} className="cursor-pointer">
                <PenLine className="w-4 h-4" />Co-sign {selected.size || ""}
              </Button>
            </>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          Medications added, changed or stopped by anyone other than a nurse need a nurse's co-sign within 72 hours.
        </p>
        {data.pending.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><ShieldCheck /></EmptyMedia>
              <EmptyTitle>All caught up</EmptyTitle>
              <EmptyDescription>No medication entries are waiting for a nurse co-sign.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="border rounded-xl bg-card divide-y overflow-hidden">
            {data.pending.map((r) => (
              <CosignItem key={r._id} row={r} now={now} selectable={signable.includes(r)} selected={selected.has(r._id)} onToggle={() => toggle(r._id)} />
            ))}
          </div>
        )}
        {!data.canSign && data.pending.length > 0 && <p className="text-xs text-muted-foreground">Only a nurse can co-sign.</p>}
      </div>

      {data.signed.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium text-muted-foreground flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" />Recently co-signed</h3>
          <div className="border rounded-xl bg-card divide-y overflow-hidden">
            {data.signed.map((r) => <CosignItem key={r._id} row={r} now={now} selectable={false} selected={false} onToggle={() => {}} />)}
          </div>
        </div>
      )}

      {signing && (
        <CosignDialog ids={signing} defaultName={myName} onClose={(done) => { if (done) setSelected(new Set()); setSigning(null); }} />
      )}
    </div>
  );
}
