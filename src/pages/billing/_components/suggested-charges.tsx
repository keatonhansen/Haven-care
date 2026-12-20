import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";
import { Bus, Check, ClipboardCheck, Utensils, Wrench, Users, X } from "lucide-react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { formatCents, isValidQuantity, parsePriceCents, SUGGESTION_SOURCES, type SuggestionSource } from "@/convex/chargeLogic.ts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";

type Row = NonNullable<FunctionReturnType<typeof api.chargeSuggestions.listPending>>["rows"][number];

const SOURCE_ICON: Record<SuggestionSource, React.ElementType> = {
  ride: Bus, meal_tray: Utensils, guest_meal: Users, work_order: Wrench,
};

function errorMessage(e: unknown, fallback: string) {
  return e instanceof ConvexError ? (e.data as { message: string }).message : fallback;
}

/** Charges completed services suggested; billing confirms or skips each. */
export default function SuggestedCharges({ locationId }: { locationId?: Id<"locations"> }) {
  const data = useQuery(api.chargeSuggestions.listPending, { locationId });
  const confirmMany = useMutation(api.chargeSuggestions.confirmMany);
  const [editing, setEditing] = useState<Row | null>(null);
  const [skipping, setSkipping] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);

  if (data === undefined) {
    return <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}</div>;
  }
  if (data === null) return <p className="text-sm text-muted-foreground">Only the billing office can review suggested charges.</p>;

  const total = data.rows.reduce((s, r) => s + Math.round(r.quantity * r.unitPriceCents), 0);
  // A $0 suggestion means no price was found; make billing set one rather than confirm blindly
  const priced = data.rows.filter((r) => r.unitPriceCents > 0);

  const handleConfirmAll = async () => {
    setBusy(true);
    try {
      const n = await confirmMany({ ids: priced.slice(0, 100).map((r) => r._id) });
      toast.success(`Posted ${n} charge${n === 1 ? "" : "s"}`);
    } catch (e) {
      toast.error(errorMessage(e, "Could not post the charges"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base flex items-center gap-2"><ClipboardCheck className="w-4 h-4 text-primary" />Charges to review</CardTitle>
            <p className="text-xs text-muted-foreground mt-1">Finished rides, delivered trays, guest meals and billable repairs. Confirm to post to the resident&apos;s account.</p>
          </div>
          {data.rows.length > 0 && (
            <div className="flex items-center gap-3">
              <span className="text-sm font-semibold tabular-nums">{formatCents(total)}</span>
              <Button size="sm" onClick={handleConfirmAll} disabled={busy || priced.length === 0} className="gap-1.5 cursor-pointer">
                <Check className="w-4 h-4" /> Confirm all priced ({Math.min(priced.length, 100)})
              </Button>
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {data.rows.length === 0 ? (
          <Empty className="py-6">
            <EmptyHeader>
              <EmptyMedia variant="icon"><ClipboardCheck /></EmptyMedia>
              <EmptyTitle className="text-sm">Nothing to review</EmptyTitle>
              <EmptyDescription>When a ride returns, a tray is delivered or a repair is marked billable, the charge waits here for you.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="rounded-lg border divide-y">
            {data.rows.map((r) => <SuggestionRow key={r._id} row={r} onEdit={() => setEditing(r)} onSkip={() => setSkipping(r)} />)}
          </div>
        )}
        {data.hasMore && <p className="text-xs text-muted-foreground pt-3">Showing the first 200. Confirm or skip these to see more.</p>}
      </CardContent>
      {editing && <ConfirmDialog row={editing} onClose={() => setEditing(null)} />}
      {skipping && <SkipDialog row={skipping} onClose={() => setSkipping(null)} />}
    </Card>
  );
}

function SuggestionRow({ row, onEdit, onSkip }: { row: Row; onEdit: () => void; onSkip: () => void }) {
  const Icon = SOURCE_ICON[row.source];
  const amount = Math.round(row.quantity * row.unitPriceCents);
  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 px-3 py-2.5">
      <div className="flex items-start gap-3 flex-1 min-w-0">
        <Icon className="w-4 h-4 mt-0.5 text-muted-foreground shrink-0" />
        <div className="min-w-0">
          <p className="text-sm font-medium truncate">
            {row.residentName}{row.unitNumber && <span className="font-normal text-muted-foreground"> · Unit {row.unitNumber}</span>}
          </p>
          <p className="text-xs text-muted-foreground truncate">
            {row.description}{row.quantity !== 1 ? ` × ${row.quantity}` : ""} · {format(parseISO(row.serviceDate), "MMM d")}
            {row.detail ? ` · ${row.detail}` : ""}
          </p>
          <div className="flex flex-wrap gap-1 pt-1">
            <Badge variant="secondary" className="text-[10px]">{SUGGESTION_SOURCES[row.source]}</Badge>
            {row.unitPriceCents === 0 && <Badge variant="destructive" className="text-[10px]">Needs a price</Badge>}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2 justify-end">
        <span className="text-sm font-semibold tabular-nums w-20 text-right">{formatCents(amount)}</span>
        <Button size="sm" variant="secondary" onClick={onEdit} className="cursor-pointer gap-1"><Check className="w-3.5 h-3.5" />Confirm</Button>
        <Button size="sm" variant="ghost" onClick={onSkip} className="cursor-pointer gap-1 text-muted-foreground"><X className="w-3.5 h-3.5" />Skip</Button>
      </div>
    </div>
  );
}

function ConfirmDialog({ row, onClose }: { row: Row; onClose: () => void }) {
  const confirm = useMutation(api.chargeSuggestions.confirm);
  const [qty, setQty] = useState(String(row.quantity));
  const [price, setPrice] = useState((row.unitPriceCents / 100).toFixed(2));
  const [saving, setSaving] = useState(false);
  const quantity = Number(qty);
  const unitPriceCents = parsePriceCents(price);
  const valid = isValidQuantity(quantity) && unitPriceCents !== undefined && unitPriceCents > 0;

  const handleSave = async () => {
    if (!valid || unitPriceCents === undefined) return;
    setSaving(true);
    try {
      await confirm({ id: row._id, quantity, unitPriceCents });
      toast.success("Charge posted");
      onClose();
    } catch (e) {
      toast.error(errorMessage(e, "Could not post the charge"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader><DialogTitle>Confirm charge</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <p className="text-sm"><span className="font-medium">{row.residentName}</span>: {row.description}</p>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="sq">Quantity ({row.unit})</Label>
              <Input id="sq" type="number" min="0" step="1" value={qty} onChange={(e) => setQty(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sp">Price each ($)</Label>
              <Input id="sp" type="number" min="0" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} />
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            Total: <span className="font-semibold text-foreground">{valid && unitPriceCents !== undefined ? formatCents(Math.round(quantity * unitPriceCents)) : "—"}</span>
          </p>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={handleSave} disabled={!valid || saving} className="cursor-pointer">{saving ? "Posting..." : "Post charge"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SkipDialog({ row, onClose }: { row: Row; onClose: () => void }) {
  const skip = useMutation(api.chargeSuggestions.skip);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSkip = async () => {
    setSaving(true);
    try {
      await skip({ id: row._id, reason: reason.trim() || undefined });
      toast.success("Skipped");
      onClose();
    } catch (e) {
      toast.error(errorMessage(e, "Could not skip"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader><DialogTitle>Skip this charge?</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">{row.residentName}: {row.description}. Nothing will be billed.</p>
        <div className="space-y-1.5">
          <Label htmlFor="sr">Reason <span className="text-muted-foreground text-xs">(optional)</span></Label>
          <Input id="sr" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Included in care plan" />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button variant="destructive" onClick={handleSkip} disabled={saving} className="cursor-pointer">{saving ? "Skipping..." : "Skip charge"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
