import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import {
  CATEGORY_KEYS, CHARGE_CATEGORIES, formatCents, isValidQuantity, lineAmountCents, parsePriceCents, type ChargeCategory,
} from "@/convex/chargeLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";

const CUSTOM = "custom";

type Props = { leadId: Id<"leads">; locationId: Id<"locations"> | null; residentName: string; open: boolean; onOpenChange: (o: boolean) => void };

/** Post an extra (briefs, guest meal, replacement key...) to a resident's account. */
export default function PostChargeDialog({ leadId, locationId, residentName, open, onOpenChange }: Props) {
  // Use the resident's community price list, not the signed-in user's default
  const list = useQuery(api.charges.listItems, open ? { locationId: locationId ?? undefined } : "skip");
  const post = useMutation(api.charges.postCharge);
  const [itemId, setItemId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [date, setDate] = useState(todayLocal());
  const [note, setNote] = useState("");
  const [price, setPrice] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<ChargeCategory>("other");
  const [busy, setBusy] = useState(false);

  const items = list?.items ?? [];
  const canManage = list?.canManage ?? false;
  const item = items.find((i) => i._id === itemId);
  const isCustom = itemId === CUSTOM;
  const grouped = useMemo(() => {
    const rows = list?.items ?? [];
    return CATEGORY_KEYS.map((c) => ({ c, rows: rows.filter((i) => i.isActive && i.category === c) })).filter((g) => g.rows.length > 0);
  }, [list]);

  const qty = Number(quantity);
  // Billing staff may override the list price; everyone else posts at list price
  const priceCents = price.trim() ? parsePriceCents(price) : item?.priceCents;
  const total = isValidQuantity(qty) && priceCents !== undefined ? lineAmountCents(qty, priceCents) : undefined;

  const reset = () => {
    setItemId(""); setQuantity("1"); setDate(todayLocal()); setNote(""); setPrice(""); setDescription(""); setCategory("other");
  };
  const pick = (id: string) => {
    setItemId(id);
    setPrice("");
  };

  const submit = async () => {
    if (!itemId) return toast.error("Pick an item");
    if (!isValidQuantity(qty)) return toast.error("Enter a quantity greater than 0");
    if (isCustom && !description.trim()) return toast.error("Describe the charge");
    if ((isCustom || price.trim()) && priceCents === undefined) return toast.error("Enter a valid price, like 12.50");
    setBusy(true);
    try {
      await post({
        leadId,
        itemId: isCustom ? undefined : (itemId as Id<"charge_items">),
        description: isCustom ? description : undefined,
        category: isCustom ? category : undefined,
        unitPriceCents: canManage && (isCustom || price.trim()) ? priceCents : undefined,
        quantity: qty,
        serviceDate: date,
        note: note || undefined,
      });
      toast.success(`Charged ${residentName} ${total !== undefined ? formatCents(total) : ""}`.trim());
      reset();
      onOpenChange(false);
    } catch (err) {
      toast.error(errorText(err, "Couldn't post the charge"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) reset(); onOpenChange(o); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Post a charge</DialogTitle>
          <DialogDescription>Bill {residentName} for an extra item or service. It goes on the next invoice.</DialogDescription>
        </DialogHeader>
        {list === undefined ? (
          <div className="flex justify-center py-8"><Spinner /></div>
        ) : items.length === 0 && !canManage ? (
          <p className="text-sm text-muted-foreground py-4">No price list has been set up for this community yet. Ask the billing office to add one.</p>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Item</Label>
              <Select value={itemId} onValueChange={pick}>
                <SelectTrigger className="w-full"><SelectValue placeholder="Choose from the price list" /></SelectTrigger>
                <SelectContent>
                  {grouped.map((g) => (
                    <SelectGroup key={g.c}>
                      <SelectLabel>{CHARGE_CATEGORIES[g.c]}</SelectLabel>
                      {g.rows.map((i) => (
                        <SelectItem key={i._id} value={i._id}>{i.name} · {formatCents(i.priceCents)} / {i.unit}</SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                  {canManage && <SelectItem value={CUSTOM}>Something else (custom charge)</SelectItem>}
                </SelectContent>
              </Select>
            </div>

            {isCustom && (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5 col-span-2">
                  <Label>Description</Label>
                  <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Carpet cleaning after spill" />
                </div>
                <div className="space-y-1.5">
                  <Label>Category</Label>
                  <Select value={category} onValueChange={(v) => setCategory(v as ChargeCategory)}>
                    <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>{CATEGORY_KEYS.map((c) => <SelectItem key={c} value={c}>{CHARGE_CATEGORIES[c]}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Quantity{item ? ` (${item.unit})` : ""}</Label>
                <Input inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Date of service</Label>
                <Input type="date" value={date} max={todayLocal()} onChange={(e) => setDate(e.target.value)} />
              </div>
              {canManage && (item || isCustom) && (
                <div className="space-y-1.5 col-span-2">
                  <Label>Price per {item?.unit ?? "item"}</Label>
                  <Input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder={item ? `${(item.priceCents / 100).toFixed(2)} (list price)` : "25.00"} />
                </div>
              )}
            </div>
            <div className="space-y-1.5">
              <Label>Note (optional)</Label>
              <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Requested by daughter; 2 packs size L" />
            </div>
            <div className="flex items-center justify-between rounded-lg bg-muted px-3 py-2">
              <span className="text-sm text-muted-foreground">Total</span>
              <span className="text-lg font-semibold tabular-nums">{total !== undefined ? formatCents(total) : "—"}</span>
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} className="cursor-pointer">Cancel</Button>
          <Button onClick={submit} disabled={busy || !itemId} className="cursor-pointer">{busy && <Spinner />}Post charge</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
