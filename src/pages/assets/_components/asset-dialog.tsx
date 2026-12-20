import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { ASSET_CATEGORIES, CATEGORY_LABELS, type AssetCategory } from "@/convex/assetLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

type Form = {
  name: string; category: AssetCategory; area: string; manufacturer: string; model: string; serialNumber: string;
  purchaseDate: string; warrantyEnds: string; cost: string; vendorId: string; notes: string;
};

const fromAsset = (a?: Doc<"assets">): Form => ({
  name: a?.name ?? "", category: a?.category ?? "hvac", area: a?.area ?? "", manufacturer: a?.manufacturer ?? "",
  model: a?.model ?? "", serialNumber: a?.serialNumber ?? "", purchaseDate: a?.purchaseDate ?? "", warrantyEnds: a?.warrantyEnds ?? "",
  cost: a?.costCents !== undefined ? (a.costCents / 100).toFixed(2) : "", vendorId: a?.vendorId ?? "none", notes: a?.notes ?? "",
});

/** Add a new asset (gets the next tag number) or edit one. */
export default function AssetDialog({ locationId, asset, onClose, onCreated }: {
  locationId?: Id<"locations">; asset?: Doc<"assets">; onClose: () => void; onCreated?: (id: Id<"assets">, tag: string) => void;
}) {
  const create = useMutation(api.assets.create);
  const update = useMutation(api.assets.update);
  const vendors = useQuery(api.vendors.list, { activeOnly: true });
  const [f, setF] = useState<Form>(() => fromAsset(asset));
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<Form>) => setF((x) => ({ ...x, ...patch }));

  const save = async () => {
    const costCents = f.cost.trim() ? Math.round(Number(f.cost) * 100) : undefined;
    if (costCents !== undefined && !Number.isFinite(costCents)) return toast.error("Enter the cost as a number");
    const fields = {
      name: f.name, category: f.category, area: f.area, manufacturer: f.manufacturer, model: f.model, serialNumber: f.serialNumber,
      purchaseDate: f.purchaseDate || undefined, warrantyEnds: f.warrantyEnds || undefined, costCents, notes: f.notes,
      vendorId: f.vendorId === "none" ? undefined : (f.vendorId as Id<"vendors">),
    };
    setBusy(true);
    try {
      if (asset) {
        await update({ id: asset._id, ...fields });
        toast.success("Asset updated");
      } else {
        const res = await create({ locationId, ...fields });
        toast.success(`Tagged as ${res.tag}`);
        onCreated?.(res.id, res.tag);
      }
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the asset"));
    } finally {
      setBusy(false);
    }
  };

  const text = (id: keyof Form, label: string, placeholder: string, type = "text") => (
    <div className="space-y-1.5">
      <Label htmlFor={`as-${id}`}>{label}</Label>
      <Input id={`as-${id}`} type={type} value={f[id]} placeholder={placeholder} onChange={(e) => set({ [id]: e.target.value })} />
    </div>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{asset ? "Edit asset" : "Tag new equipment"}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">{text("name", "Name", "Walk-in freezer")}</div>
          <div className="space-y-1.5">
            <Label>Category</Label>
            <Select value={f.category} onValueChange={(v) => set({ category: v as AssetCategory })}>
              <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
              <SelectContent>{ASSET_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{CATEGORY_LABELS[c]}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {text("area", "Where it is", "Kitchen")}
          {text("manufacturer", "Manufacturer", "True")}
          {text("model", "Model", "T-49F")}
          <div className="sm:col-span-2">{text("serialNumber", "Serial number", "8241567")}</div>
          {text("purchaseDate", "Purchased", "", "date")}
          {text("warrantyEnds", "Warranty ends", "", "date")}
          {text("cost", "Cost ($)", "4500.00")}
          <div className="space-y-1.5">
            <Label>Service vendor</Label>
            <Select value={f.vendorId} onValueChange={(v) => set({ vendorId: v })}>
              <SelectTrigger className="w-full cursor-pointer"><SelectValue placeholder="None" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">None</SelectItem>
                {(vendors ?? []).map((v) => <SelectItem key={v._id} value={v._id}>{v.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="sm:col-span-2 space-y-1.5">
            <Label htmlFor="as-notes">Notes</Label>
            <Textarea id="as-notes" rows={2} value={f.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Filter size 20x25x1, service contract #1234" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy} className="cursor-pointer">Cancel</Button>
          <Button onClick={save} disabled={busy || !f.name.trim()} className="cursor-pointer">{busy && <Spinner />}{asset ? "Save" : "Tag it"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
