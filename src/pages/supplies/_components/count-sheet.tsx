import { useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { Check, Search } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { SupplyRow } from "@/convex/supplies.ts";
import { SUPPLY_CATEGORIES, parseQuantity, type SupplyCategory } from "@/convex/supplyLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText } from "../_lib/errors.ts";

/**
 * Walk-through count: big number pads per item, saved together at the end.
 * Blank entries are skipped so a partial count (one closet) is fine.
 */
export default function CountSheet({ items, category }: { items: SupplyRow[]; category: SupplyCategory | "all" }) {
  const recordCounts = useMutation(api.supplies.recordCounts);
  const [entries, setEntries] = useState<Record<Id<"supply_items">, string>>({});
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);

  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    return items.filter((i) => (category === "all" || i.category === category) && (!term || i.name.toLowerCase().includes(term)));
  }, [items, category, search]);

  const filled = Object.entries(entries).filter(([, v]) => v.trim() !== "");
  const invalid = filled.filter(([, v]) => parseQuantity(v) === null).length;

  const save = async () => {
    if (invalid) return toast.error("Counts must be whole numbers");
    setBusy(true);
    try {
      const counts = filled.map(([itemId, v]) => ({ itemId: itemId as Id<"supply_items">, onHand: parseQuantity(v) ?? 0 }));
      const { saved } = await recordCounts({ counts });
      toast.success(`Saved ${saved} count${saved === 1 ? "" : "s"}`);
      setEntries({});
    } catch (err) {
      toast.error(errorText(err, "Couldn't save counts"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 pb-24">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find an item" className="pl-9 h-11" />
      </div>
      <p className="text-xs text-muted-foreground">Enter what's on the shelf. Leave an item blank to skip it.</p>
      <div className="divide-y rounded-xl border bg-card">
        {shown.map((item) => {
          const raw = entries[item._id] ?? "";
          const bad = raw.trim() !== "" && parseQuantity(raw) === null;
          return (
            <div key={item._id} className="flex items-center gap-3 px-4 py-3">
              <div className="flex-1 min-w-0">
                <p className="font-medium truncate">{item.name}</p>
                <p className="text-xs text-muted-foreground">
                  {SUPPLY_CATEGORIES[item.category]} · par {item.parLevel} {item.unit} · last {item.onHand}
                </p>
              </div>
              <Input
                aria-label={`Count for ${item.name}`}
                inputMode="numeric"
                pattern="[0-9]*"
                value={raw}
                placeholder="–"
                onChange={(e) => setEntries((s) => ({ ...s, [item._id]: e.target.value }))}
                className={cn("w-24 h-12 text-center text-lg font-semibold tabular-nums", bad && "border-destructive")}
              />
            </div>
          );
        })}
        {shown.length === 0 && <p className="px-4 py-6 text-sm text-center text-muted-foreground">No items match.</p>}
      </div>

      {filled.length > 0 && (
        <div className="fixed bottom-4 inset-x-4 md:left-auto md:right-8 md:w-96 z-30 flex items-center gap-3 rounded-xl border bg-card p-3 shadow-lg">
          <span className="flex-1 text-sm"><strong>{filled.length}</strong> item{filled.length === 1 ? "" : "s"} counted</span>
          <Button variant="ghost" onClick={() => setEntries({})} className="cursor-pointer">Clear</Button>
          <Button onClick={save} disabled={busy} className="h-11 cursor-pointer">{busy ? <Spinner /> : <Check className="w-4 h-4" />}Save count</Button>
        </div>
      )}
    </div>
  );
}
