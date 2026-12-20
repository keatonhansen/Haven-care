import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { api } from "@/convex/_generated/api.js";
import { EVENT_LABELS, type AssetEventKind } from "@/convex/assetLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group.tsx";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";

const KINDS: Exclude<AssetEventKind, "status">[] = ["repair", "service", "inspection", "note"];
type Order = "none" | "normal" | "urgent";

/** Log a repair, service visit or inspection. A problem can open a work order in the same step. */
export default function LogDialog({ assetId, onClose }: { assetId: Id<"assets">; onClose: () => void }) {
  const log = useMutation(api.assets.logEvent);
  const [kind, setKind] = useState<Exclude<AssetEventKind, "status">>("repair");
  const [date, setDate] = useState(todayLocal());
  const [summary, setSummary] = useState("");
  const [cost, setCost] = useState("");
  const [order, setOrder] = useState<Order>("none");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const costCents = cost.trim() ? Math.round(Number(cost) * 100) : undefined;
    if (costCents !== undefined && !Number.isFinite(costCents)) return toast.error("Enter the cost as a number");
    setBusy(true);
    try {
      const res = await log({ id: assetId, kind, date, summary, costCents, openWorkOrder: order === "none" ? undefined : order });
      toast.success(res.workOrderId ? "Logged and work order opened" : "Logged");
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
        <DialogHeader><DialogTitle>Log work</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <ToggleGroup type="single" variant="outline" value={kind} onValueChange={(v) => KINDS.includes(v as typeof kind) && setKind(v as typeof kind)} className="w-full">
            {KINDS.map((k) => <ToggleGroupItem key={k} value={k} className="flex-1 cursor-pointer">{EVENT_LABELS[k]}</ToggleGroupItem>)}
          </ToggleGroup>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="ev-date">Date</Label>
              <Input id="ev-date" type="date" value={date} max={todayLocal()} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ev-cost">Cost ($)</Label>
              <Input id="ev-cost" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="0.00" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ev-summary">What was done or found</Label>
            <Textarea id="ev-summary" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Replaced condenser fan motor" />
          </div>
          <div className="space-y-1.5">
            <Label>Open a work order?</Label>
            <ToggleGroup type="single" variant="outline" value={order} onValueChange={(v) => (v === "none" || v === "normal" || v === "urgent") && setOrder(v)}>
              <ToggleGroupItem value="none" className="cursor-pointer px-3">No</ToggleGroupItem>
              <ToggleGroupItem value="normal" className="cursor-pointer px-3">Yes</ToggleGroupItem>
              <ToggleGroupItem value="urgent" className="cursor-pointer px-3">Urgent</ToggleGroupItem>
            </ToggleGroup>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy} className="cursor-pointer">Cancel</Button>
          <Button onClick={save} disabled={busy || !summary.trim()} className="cursor-pointer">{busy && <Spinner />}Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
