import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { SupplyRow } from "@/convex/supplies.ts";
import { SUPPLY_CATEGORIES, parseQuantity, type SupplyCategory } from "@/convex/supplyLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";

import { errorText } from "../_lib/errors.ts";

type Form = {
  name: string; category: SupplyCategory; unit: string; parLevel: string; packSize: string;
  onHand: string; vendorName: string; vendorItemNumber: string; unitCost: string;
};

const toForm = (item?: SupplyRow): Form => ({
  name: item?.name ?? "",
  category: item?.category ?? "incontinence",
  unit: item?.unit ?? "box",
  parLevel: item ? String(item.parLevel) : "",
  packSize: item?.packSize ? String(item.packSize) : "",
  onHand: item ? String(item.onHand) : "0",
  vendorName: item?.vendorName ?? "",
  vendorItemNumber: item?.vendorItemNumber ?? "",
  unitCost: item?.unitCost !== undefined ? String(item.unitCost) : "",
});

/** Add or edit one supply item. */
export default function ItemDialog({
  item, locationId, onClose,
}: { item?: SupplyRow; locationId: Id<"locations">; onClose: () => void }) {
  const create = useMutation(api.supplies.create);
  const update = useMutation(api.supplies.update);
  const archive = useMutation(api.supplies.archive);
  const [form, setForm] = useState<Form>(() => toForm(item));
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    const parLevel = parseQuantity(form.parLevel);
    const onHand = parseQuantity(form.onHand);
    const packSize = form.packSize.trim() ? parseQuantity(form.packSize) : undefined;
    const unitCost = form.unitCost.trim() ? Number(form.unitCost) : undefined;
    if (!form.name.trim()) return toast.error("Enter an item name");
    if (parLevel === null) return toast.error("Par level must be a whole number");
    if (packSize === null || packSize === 0) return toast.error("Pack size must be a whole number of at least 1");
    if (unitCost !== undefined && (!Number.isFinite(unitCost) || unitCost < 0)) return toast.error("Enter a valid cost");
    if (!item && onHand === null) return toast.error("On hand must be a whole number");

    const fields = {
      name: form.name, category: form.category, unit: form.unit, parLevel,
      packSize, unitCost, vendorName: form.vendorName, vendorItemNumber: form.vendorItemNumber,
    };
    setBusy(true);
    try {
      if (item) await update({ itemId: item._id, ...fields });
      else await create({ locationId, onHand: onHand ?? 0, ...fields });
      toast.success(item ? "Item updated" : "Item added");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the item"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!item) return;
    setBusy(true);
    try {
      await archive({ itemId: item._id });
      toast.success(`${item.name} removed`);
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't remove the item"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{item ? "Edit supply item" : "Add supply item"}</DialogTitle></DialogHeader>
        <div className="grid grid-cols-2 gap-4">
          <div className="col-span-2 space-y-1.5">
            <Label htmlFor="s-name">Item</Label>
            <Input id="s-name" value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Briefs - Large" />
          </div>
          <div className="space-y-1.5">
            <Label>Category</Label>
            <Select value={form.category} onValueChange={(v) => set("category", v as SupplyCategory)}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(Object.keys(SUPPLY_CATEGORIES) as SupplyCategory[]).map((c) => <SelectItem key={c} value={c}>{SUPPLY_CATEGORIES[c]}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="s-unit">Counted by the</Label>
            <Input id="s-unit" value={form.unit} onChange={(e) => set("unit", e.target.value)} placeholder="box" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="s-par">Par level</Label>
            <Input id="s-par" inputMode="numeric" value={form.parLevel} onChange={(e) => set("parLevel", e.target.value)} placeholder="20" />
          </div>
          {!item && (
            <div className="space-y-1.5">
              <Label htmlFor="s-onhand">On hand now</Label>
              <Input id="s-onhand" inputMode="numeric" value={form.onHand} onChange={(e) => set("onHand", e.target.value)} />
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="s-pack">Order in packs of</Label>
            <Input id="s-pack" inputMode="numeric" value={form.packSize} onChange={(e) => set("packSize", e.target.value)} placeholder="Optional" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="s-cost">Cost per {form.unit || "unit"}</Label>
            <Input id="s-cost" inputMode="decimal" value={form.unitCost} onChange={(e) => set("unitCost", e.target.value)} placeholder="Optional" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="s-vendor">Supplier</Label>
            <Input id="s-vendor" value={form.vendorName} onChange={(e) => set("vendorName", e.target.value)} placeholder="McKesson" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="s-sku">Supplier item number</Label>
            <Input id="s-sku" value={form.vendorItemNumber} onChange={(e) => set("vendorItemNumber", e.target.value)} placeholder="Optional" />
          </div>
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          {item ? (
            <Button variant="ghost" className="text-destructive cursor-pointer" onClick={remove} disabled={busy}>Remove item</Button>
          ) : <span />}
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
            <Button onClick={submit} disabled={busy} className="cursor-pointer">{busy && <Spinner />}Save</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
