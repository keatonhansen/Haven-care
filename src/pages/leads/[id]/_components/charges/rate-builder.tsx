import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { RATE_GROUPS, rateLabel, type RateGroup } from "@/convex/chargeLogic.ts";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { cn } from "@/lib/utils.ts";
import { pricesFromPicks, type RatePicks } from "../../_lib/rate-picks.ts";

const NONE = "none";
type Row = Doc<"rate_card_items">;

type Props = {
  locationId: Id<"locations"> | undefined;
  picks: RatePicks;
  /** Called with the new picks and the dollar amounts they add up to. */
  onChange: (picks: RatePicks, prices: ReturnType<typeof pricesFromPicks>) => void;
};

/** Pick apartment, care levels and add-ons from the community rate card to fill in a monthly rate. */
export default function RateBuilder({ locationId, picks, onChange }: Props) {
  const card = useQuery(api.rateCard.list, { locationId });
  if (card === undefined) return <Skeleton className="h-32 w-full" />;
  if (!card || card.rows.length === 0) {
    return <p className="text-xs text-muted-foreground">No rate card for this community yet. Add one on the Billing page under Rate card, or enter amounts below.</p>;
  }
  const rows = card.rows;
  const byGroup = (...g: RateGroup[]) => rows.filter((r) => g.includes(r.group));
  const update = (next: RatePicks) => onChange(next, pricesFromPicks(rows, next));
  const isMemoryCare = rows.some((r) => r.group === "memory_care" && r.name === picks.apartment);

  const pick = (label: string, key: "apartment" | "careLevel" | "medLevel" | "incontinenceLevel", options: Row[]) => (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <Select value={picks[key] ?? NONE} onValueChange={(v) => update({ ...picks, [key]: v === NONE ? undefined : v })}>
        <SelectTrigger className="h-8 w-full text-sm"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>None</SelectItem>
          {options.map((r) => (
            <SelectItem key={r._id} value={r.name}>{r.name} · {rateLabel(r)}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  const addons = byGroup("addon");
  const toggleAddon = (name: string) => {
    const set = new Set(picks.addons ?? []);
    if (set.has(name)) set.delete(name); else set.add(name);
    update({ ...picks, addons: [...set] });
  };

  return (
    <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
      <p className="text-xs font-medium">From the rate card</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {pick("Apartment", "apartment", byGroup("apartment", "memory_care"))}
        {pick(RATE_GROUPS.care_level, "careLevel", byGroup("care_level"))}
        {pick(RATE_GROUPS.medication, "medLevel", byGroup("medication"))}
        {pick(RATE_GROUPS.incontinence, "incontinenceLevel", byGroup("incontinence"))}
      </div>
      {isMemoryCare && (
        <p className="text-xs text-muted-foreground">Memory care includes cares, med management and personal laundry. Only add levels for an extended care fee.</p>
      )}
      {addons.length > 0 && (
        <div className="space-y-1">
          <Label className="text-xs">{RATE_GROUPS.addon}</Label>
          <div className="flex flex-wrap gap-1.5">
            {addons.map((a) => {
              const on = picks.addons?.includes(a.name) ?? false;
              return (
                <button
                  key={a._id}
                  type="button"
                  onClick={() => toggleAddon(a.name)}
                  aria-pressed={on}
                  className={cn("rounded-full border px-2.5 py-1 text-xs transition-colors cursor-pointer", on ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent")}
                >
                  {a.name} · {rateLabel(a)}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <p className="text-[11px] text-muted-foreground">Apartment prices with a range start at the low end. Adjust the room rate below for location and square footage.</p>
    </div>
  );
}
