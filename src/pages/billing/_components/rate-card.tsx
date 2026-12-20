import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { ListPlus, Pencil, Plus, Trash2, Building2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { RATE_GROUPS, RATE_GROUP_KEYS, parsePriceCents, rateLabel, type RateGroup } from "@/convex/chargeLogic.ts";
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

type Row = Doc<"rate_card_items">;
type Form = { id?: Id<"rate_card_items">; group: RateGroup; name: string; min: string; max: string; isStartingAt: boolean; note: string };
const EMPTY: Form = { group: "care_level", name: "", min: "", max: "", isStartingAt: false, note: "" };
const toDollars = (c?: number) => (c === undefined ? "" : String(c / 100));

/** Monthly rates: apartments, memory care, care levels and add-ons. Used to build a resident's monthly rate. */
export default function RateCard({ locationId }: { locationId?: Id<"locations"> }) {
  const data = useQuery(api.rateCard.list, { locationId });
  const seed = useMutation(api.rateCard.seedDefaults);
  const save = useMutation(api.rateCard.save);
  const remove = useMutation(api.rateCard.remove);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);

  if (data === undefined) return <Skeleton className="h-64 w-full rounded-xl" />;
  if (data === null || !data.locationId) return null;
  const loc = data.locationId;

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      return true;
    } catch (err) {
      toast.error(errorText(err, "Something went wrong"));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (!form) return;
    const minCents = parsePriceCents(form.min);
    const maxCents = form.max.trim() ? parsePriceCents(form.max) : undefined;
    if (!form.name.trim()) return toast.error("Enter a name");
    if (minCents === undefined || (form.max.trim() && maxCents === undefined)) return toast.error("Enter a valid price, like 4100");
    const ok = await run(
      () => save({ id: form.id, locationId: loc, group: form.group, name: form.name, minCents, maxCents, isStartingAt: form.isStartingAt, note: form.note || undefined }),
      form.id ? "Rate updated" : "Rate added",
    );
    if (ok) setForm(null);
  };
  const edit = (r: Row) => setForm({ id: r._id, group: r.group, name: r.name, min: toDollars(r.minCents), max: toDollars(r.maxCents), isStartingAt: !!r.isStartingAt, note: r.note ?? "" });
  const groups = RATE_GROUP_KEYS.map((g) => ({ g, rows: data.rows.filter((r) => r.group === g) })).filter((x) => x.rows.length > 0);

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base flex items-center gap-2"><Building2 className="w-4 h-4 text-primary" />Monthly rate card</CardTitle>
            <p className="text-xs text-muted-foreground mt-1">Pick from these on a resident&apos;s Billing tab to fill in their monthly rate.</p>
          </div>
          {data.rows.length > 0 && <Button size="sm" onClick={() => setForm(EMPTY)} className="gap-1.5 cursor-pointer"><Plus className="w-4 h-4" />Add rate</Button>}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {data.rows.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><Building2 /></EmptyMedia>
              <EmptyTitle>No rate card yet</EmptyTitle>
              <EmptyDescription>Load the Abbington 2026 rate sheet (apartments, care levels, med management, incontinence and add-ons), then adjust as needed.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent className="flex-row justify-center gap-2">
              <Button size="sm" disabled={busy} onClick={() => run(() => seed({ locationId: loc }), "Rate sheet loaded")} className="cursor-pointer">
                {busy ? <Spinner /> : <ListPlus className="w-4 h-4" />}Load 2026 rate sheet
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setForm(EMPTY)} className="cursor-pointer">Start blank</Button>
            </EmptyContent>
          </Empty>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {groups.map(({ g, rows }) => (
              <section key={g} className="space-y-1.5">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{RATE_GROUPS[g]}</h4>
                <div className="rounded-lg border divide-y">
                  {rows.map((r) => (
                    <div key={r._id} className="flex items-center gap-2 px-3 py-2">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm truncate">{r.name}</p>
                        {r.note && <p className="text-[11px] text-muted-foreground truncate">{r.note}</p>}
                      </div>
                      <span className="text-sm tabular-nums whitespace-nowrap">{rateLabel(r)}<span className="text-muted-foreground"> /mo</span></span>
                      <Button size="sm" variant="ghost" onClick={() => edit(r)} className="h-7 w-7 p-0 cursor-pointer" aria-label={`Edit ${r.name}`}><Pencil className="w-3.5 h-3.5" /></Button>
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => remove({ id: r._id }), "Rate removed")} className="h-7 w-7 p-0 text-destructive hover:text-destructive cursor-pointer" aria-label={`Remove ${r.name}`}><Trash2 className="w-3.5 h-3.5" /></Button>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </CardContent>

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>{form?.id ? "Edit rate" : "Add rate"}</DialogTitle></DialogHeader>
          {form && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label>Group</Label>
                <Select value={form.group} onValueChange={(v) => setForm({ ...form, group: v as RateGroup })}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>{RATE_GROUP_KEYS.map((g) => <SelectItem key={g} value={g}>{RATE_GROUPS[g]}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Name</Label>
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Care level one" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Monthly price</Label>
                  <Input inputMode="decimal" value={form.min} onChange={(e) => setForm({ ...form, min: e.target.value })} placeholder="700" />
                </div>
                <div className="space-y-1.5">
                  <Label>Up to (optional)</Label>
                  <Input inputMode="decimal" value={form.max} disabled={form.isStartingAt} onChange={(e) => setForm({ ...form, max: e.target.value })} placeholder="For a range" />
                </div>
              </div>
              <label className="flex items-center justify-between gap-3 text-sm cursor-pointer">
                Show as &quot;starting at&quot;
                <Switch checked={form.isStartingAt} onCheckedChange={(c) => setForm({ ...form, isStartingAt: c, max: c ? "" : form.max })} />
              </label>
              <div className="space-y-1.5">
                <Label>Note (optional)</Label>
                <Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Includes personal laundry" />
              </div>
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
