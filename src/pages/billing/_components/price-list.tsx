import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { ListPlus, Pencil, Plus, Tags } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { CATEGORY_KEYS, CHARGE_CATEGORIES, formatCents, parsePriceCents, type ChargeCategory } from "@/convex/chargeLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

type Item = Doc<"charge_items">;
type Form = { id?: Id<"charge_items">; name: string; category: ChargeCategory; price: string; unit: string; isActive: boolean };
const EMPTY: Form = { name: "", category: "other", price: "", unit: "each", isActive: true };

/** The community's price list of billable extras. */
export default function PriceList({ locationId }: { locationId?: Id<"locations"> }) {
  const data = useQuery(api.charges.listItems, { locationId });
  const seed = useMutation(api.charges.seedDefaults);
  const save = useMutation(api.charges.saveItem);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);

  if (data === undefined) return <Skeleton className="h-64 w-full rounded-xl" />;
  if (data === null || !data.locationId) return null;
  const loc = data.locationId;

  const edit = (i: Item) => setForm({ id: i._id, name: i.name, category: i.category, price: (i.priceCents / 100).toFixed(2), unit: i.unit, isActive: i.isActive });

  const submit = async () => {
    if (!form) return;
    const priceCents = parsePriceCents(form.price);
    if (!form.name.trim()) return toast.error("Enter a name");
    if (priceCents === undefined) return toast.error("Enter a valid price, like 12.50");
    setBusy(true);
    try {
      await save({ id: form.id, locationId: loc, name: form.name, category: form.category, priceCents, unit: form.unit, isActive: form.isActive });
      toast.success(form.id ? "Price updated" : "Item added");
      setForm(null);
    } catch (err) {
      toast.error(errorText(err, "Couldn't save"));
    } finally {
      setBusy(false);
    }
  };
  const seedList = async () => {
    setBusy(true);
    try {
      const n = await seed({ locationId: loc });
      toast.success(`Added ${n} common items. Adjust the prices to match your community.`);
    } catch (err) {
      toast.error(errorText(err, "Couldn't add items"));
    } finally {
      setBusy(false);
    }
  };

  const groups = CATEGORY_KEYS.map((c) => ({ c, rows: data.items.filter((i) => i.category === c) })).filter((g) => g.rows.length > 0);

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base flex items-center gap-2"><Tags className="w-4 h-4 text-primary" />Price list</CardTitle>
          {data.canManage && data.items.length > 0 && (
            <Button size="sm" onClick={() => setForm(EMPTY)} className="gap-1.5 cursor-pointer"><Plus className="w-4 h-4" />Add item</Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {data.items.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><Tags /></EmptyMedia>
              <EmptyTitle>No price list yet</EmptyTitle>
              <EmptyDescription>Start with common extras like transportation, guest meals, briefs, wipes and replacement keys, then set your own prices.</EmptyDescription>
            </EmptyHeader>
            {data.canManage && (
              <EmptyContent className="flex-row justify-center gap-2">
                <Button size="sm" onClick={seedList} disabled={busy} className="cursor-pointer">{busy ? <Spinner /> : <ListPlus className="w-4 h-4" />}Add common items</Button>
                <Button size="sm" variant="secondary" onClick={() => setForm(EMPTY)} className="cursor-pointer">Start blank</Button>
              </EmptyContent>
            )}
          </Empty>
        ) : groups.map((g) => (
          <section key={g.c} className="space-y-1.5">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{CHARGE_CATEGORIES[g.c]}</h4>
            <div className="rounded-lg border divide-y">
              {g.rows.map((i) => (
                <div key={i._id} className="flex items-center gap-3 px-3 py-2">
                  <p className={`flex-1 min-w-0 truncate text-sm ${i.isActive ? "" : "text-muted-foreground line-through"}`}>{i.name}</p>
                  {!i.isActive && <Badge variant="secondary">Hidden</Badge>}
                  <span className="text-sm tabular-nums">{formatCents(i.priceCents)}<span className="text-muted-foreground"> / {i.unit}</span></span>
                  {data.canManage && (
                    <Button size="sm" variant="ghost" onClick={() => edit(i)} className="h-7 w-7 p-0 cursor-pointer" aria-label={`Edit ${i.name}`}>
                      <Pencil className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </section>
        ))}
      </CardContent>

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>{form?.id ? "Edit item" : "Add item"}</DialogTitle></DialogHeader>
          {form && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label>Name</Label>
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Replacement room key" />
              </div>
              <div className="space-y-1.5">
                <Label>Category</Label>
                <Select value={form.category} onValueChange={(v) => setForm({ ...form, category: v as ChargeCategory })}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>{CATEGORY_KEYS.map((c) => <SelectItem key={c} value={c}>{CHARGE_CATEGORIES[c]}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Price</Label>
                  <Input inputMode="decimal" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} placeholder="25.00" />
                </div>
                <div className="space-y-1.5">
                  <Label>Per</Label>
                  <Input value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} placeholder="each" />
                </div>
              </div>
              <label className="flex items-center justify-between gap-3 text-sm cursor-pointer">
                Show to staff when posting charges
                <Switch checked={form.isActive} onCheckedChange={(c) => setForm({ ...form, isActive: c })} />
              </label>
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setForm(null)} className="cursor-pointer">Cancel</Button>
            <Button onClick={submit} disabled={busy} className="cursor-pointer">{busy && <Spinner />}Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
