import { useState } from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { BoardRow } from "@/convex/housekeeping.ts";
import type { CleaningFrequency } from "@/convex/housekeepingLogic.ts";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { cn } from "@/lib/utils.ts";
import { DAY_SHORT, FREQUENCY_LABELS } from "../_lib/housekeeping.ts";

const NEEDED_DAYS: Record<CleaningFrequency, number> = { daily: 0, twice_weekly: 2, weekly: 1 };

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-lg border px-3 h-11 text-sm cursor-pointer transition-colors",
        active ? "border-primary bg-primary text-primary-foreground font-medium" : "hover:bg-muted",
      )}
    >
      {children}
    </button>
  );
}

type Props = { open: boolean; onClose: () => void; row: BoardRow };

export default function PlanDialog({ open, onClose, row }: Props) {
  const setPlan = useMutation(api.housekeeping.setPlan);
  const [frequency, setFrequency] = useState<CleaningFrequency>(row.frequency);
  const [days, setDays] = useState<number[]>(row.frequency === "daily" ? [] : row.cleaningDays);
  const [laundryService, setLaundryService] = useState(row.laundryService);
  const [laundryDay, setLaundryDay] = useState(row.laundryDay);
  const [notes, setNotes] = useState(row.planNotes ?? "");
  const [busy, setBusy] = useState(false);

  const needed = NEEDED_DAYS[frequency];
  const daysValid = frequency === "daily" || days.length === needed;

  const toggleDay = (d: number) =>
    setDays((cur) => {
      if (cur.includes(d)) return cur.filter((x) => x !== d);
      // Keep only as many days as the frequency allows, dropping the oldest pick
      return [...cur, d].slice(-needed);
    });

  const changeFrequency = (f: CleaningFrequency) => {
    setFrequency(f);
    setDays((cur) => cur.slice(0, NEEDED_DAYS[f]));
  };

  const save = async () => {
    setBusy(true);
    try {
      await setPlan({ leadId: row.leadId, frequency, cleaningDays: days, laundryService, laundryDay, notes });
      toast.success("Cleaning plan saved");
      onClose();
    } catch (err) {
      toast.error(err instanceof ConvexError ? (err.data as { message: string }).message : "Couldn't save the plan");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Cleaning plan</DialogTitle>
          <DialogDescription>
            {row.residentName}{row.unitNumber ? `, Apt ${row.unitNumber}` : ""}{row.careLevel ? ` · ${row.careLevel}` : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <Label>How often</Label>
          <div className="grid grid-cols-3 gap-2">
            {(Object.keys(FREQUENCY_LABELS) as CleaningFrequency[]).map((f) => (
              <Chip key={f} active={frequency === f} onClick={() => changeFrequency(f)}>{FREQUENCY_LABELS[f]}</Chip>
            ))}
          </div>
        </div>

        {frequency !== "daily" && (
          <div className="space-y-2">
            <Label>Cleaning {needed === 1 ? "day" : "days"} <span className="text-muted-foreground font-normal">(pick {needed})</span></Label>
            <div className="grid grid-cols-7 gap-1">
              {DAY_SHORT.map((d, i) => (
                <Chip key={d} active={days.includes(i)} onClick={() => toggleDay(i)}>{d}</Chip>
              ))}
            </div>
          </div>
        )}

        <div className="rounded-lg border p-3 space-y-3">
          <div className="flex items-center justify-between">
            <Label htmlFor="laundry-switch" className="cursor-pointer">Laundry service</Label>
            <Switch id="laundry-switch" checked={laundryService} onCheckedChange={setLaundryService} className="cursor-pointer" />
          </div>
          {laundryService && (
            <div className="grid grid-cols-7 gap-1">
              {DAY_SHORT.map((d, i) => (
                <Chip key={d} active={laundryDay === i} onClick={() => setLaundryDay(i)}>{d}</Chip>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="plan-notes">Notes for housekeeping</Label>
          <Textarea id="plan-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Prefers cleaning after lunch; don't move photos on dresser" />
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={save} disabled={!daysValid || busy} className="cursor-pointer">
            {busy ? "Saving..." : "Save plan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
