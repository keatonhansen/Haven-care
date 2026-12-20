import { Plus, Trash2 } from "lucide-react";
import { VACCINE_KINDS, VACCINE_LABELS, isTb, type VaccineKind } from "@/convex/residentVaccineLogic.ts";
import { blankDose, type DoseLine } from "@/lib/vaccine-doses.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Switch } from "@/components/ui/switch.tsx";

type Props = { lines: DoseLine[]; onChange: (lines: DoseLine[]) => void };

/** Editable list of vaccine doses and TB tests. */
export default function DoseEditor({ lines, onChange }: Props) {
  const set = (i: number, patch: Partial<DoseLine>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  return (
    <div className="space-y-2">
      <div className="divide-y rounded-lg border">
        {lines.map((l, i) => (
          <div key={i} className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-[1.4fr_1fr_1fr_auto]">
            <Select value={l.vaccine} onValueChange={(v) => set(i, { vaccine: v as VaccineKind, result: "none" })}>
              <SelectTrigger className="col-span-2 w-full cursor-pointer sm:col-span-1"><SelectValue /></SelectTrigger>
              <SelectContent>{VACCINE_KINDS.map((k) => <SelectItem key={k} value={k}>{VACCINE_LABELS[k]}</SelectItem>)}</SelectContent>
            </Select>
            <Input type="date" value={l.date} onChange={(e) => set(i, { date: e.target.value })} aria-label="Date" />
            {isTb(l.vaccine) && !l.declined ? (
              <Select value={l.result} onValueChange={(v) => set(i, { result: v as DoseLine["result"] })}>
                <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Result not shown</SelectItem>
                  <SelectItem value="negative">Negative</SelectItem>
                  <SelectItem value="positive">Positive</SelectItem>
                </SelectContent>
              </Select>
            ) : (
              <Input value={l.product} onChange={(e) => set(i, { product: e.target.value })} placeholder="Fluzone High-Dose" aria-label="Product" />
            )}
            <div className="col-span-2 flex items-center justify-between gap-3 sm:col-span-1 sm:justify-end">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                <Switch checked={l.declined} onCheckedChange={(c) => set(i, { declined: c })} />Declined
              </label>
              <Button type="button" size="icon" variant="ghost" onClick={() => onChange(lines.filter((_, j) => j !== i))} className="size-8 cursor-pointer text-muted-foreground hover:text-destructive" title="Remove">
                <Trash2 className="size-4" />
              </Button>
            </div>
          </div>
        ))}
        {lines.length === 0 && <p className="px-3 py-3 text-sm text-muted-foreground">No doses yet. Add each vaccine or test shown on the record.</p>}
      </div>
      <Button type="button" size="sm" variant="ghost" onClick={() => onChange([...lines, blankDose()])} className="h-8 cursor-pointer text-xs">
        <Plus className="size-3.5" />Add a dose or test
      </Button>
    </div>
  );
}
