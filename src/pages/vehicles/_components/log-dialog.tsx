import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { VehicleRow } from "@/convex/vehicles.ts";
import { LOG_KINDS, LOG_LABEL, validateLog } from "@/convex/vehiclesLogic.ts";
import type { LogKind } from "@/convex/vehiclesLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { LEVEL_STYLE, localToday } from "@/lib/day.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { optionalInt } from "../_lib/vehicles.ts";

type Props = { vehicle: VehicleRow; initialKind: LogKind; onClose: () => void };

export default function LogDialog({ vehicle, initialKind, onClose }: Props) {
  const log = useMutation(api.vehicles.logVehicle);
  const [kind, setKind] = useState<LogKind>(initialKind);
  const [date, setDate] = useState(localToday);
  const [mileage, setMileage] = useState("");
  const [passed, setPassed] = useState<boolean | undefined>(undefined);
  const [nextDueDate, setNextDueDate] = useState("");
  const [nextDueMiles, setNextDueMiles] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const inspection = kind === "inspection";
  const input = {
    kind, date, mileage: optionalInt(mileage), notes: notes.trim() || undefined,
    passed: inspection ? passed : undefined,
    nextDueDate: inspection ? undefined : nextDueDate || undefined,
    nextDueMiles: inspection ? undefined : optionalInt(nextDueMiles),
  };
  const error = validateLog(input, localToday());

  const submit = async () => {
    setBusy(true);
    try {
      await log({ vehicleId: vehicle._id, ...input });
      toast.success(inspection ? "Inspection logged" : "Service logged");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the entry"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{vehicle.name}</DialogTitle>
          <DialogDescription>{inspection ? "Weekly safety inspection before driving residents." : "Record service on the manufacturer's schedule."}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>What was done</Label>
              <Select value={kind} onValueChange={(k) => setKind(k as LogKind)}>
                <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
                <SelectContent>{LOG_KINDS.map((k) => <SelectItem key={k} value={k}>{LOG_LABEL[k]}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="vl-date">Date</Label>
              <Input id="vl-date" type="date" value={date} max={localToday()} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="vl-miles">Odometer (optional)</Label>
              <Input id="vl-miles" inputMode="numeric" value={mileage} onChange={(e) => setMileage(e.target.value)}
                placeholder={vehicle.currentMiles !== null ? `Last ${vehicle.currentMiles.toLocaleString()}` : "41250"} />
            </div>
          </div>

          {inspection ? (
            <div className="space-y-1.5">
              <Label>Result</Label>
              <div className="grid grid-cols-2 gap-1.5">
                {([true, false] as const).map((p) => (
                  <button key={String(p)} type="button" aria-pressed={passed === p} onClick={() => setPassed(p)}
                    className={cn("rounded-lg border px-2 py-2 text-sm font-medium cursor-pointer transition-colors",
                      passed === p ? cn(p ? LEVEL_STYLE.ok : LEVEL_STYLE.bad, "border-transparent ring-2 ring-primary") : "bg-background hover:bg-muted")}>
                    {p ? "Passed" : "Problem found"}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">Check lights, tires, brakes, mirrors, seat belts, lift or ramp, first aid kit and fire extinguisher.</p>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="vl-next">Next service date (optional)</Label>
                <Input id="vl-next" type="date" value={nextDueDate} min={date} onChange={(e) => setNextDueDate(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="vl-nextmi">Or at mileage (optional)</Label>
                <Input id="vl-nextmi" inputMode="numeric" value={nextDueMiles} onChange={(e) => setNextDueMiles(e.target.value)} placeholder="46250" />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="vl-notes">{inspection && passed === false ? "What's wrong" : "Notes (optional)"}</Label>
            <Textarea id="vl-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={1000}
              placeholder={inspection ? "Rear left brake light out" : "Synthetic oil, rotated tires"} />
          </div>
          {inspection && passed === false && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Don't use this vehicle for residents until it's fixed. Create a work order if it needs repair.</p>
          )}
          {error && (mileage || nextDueMiles || nextDueDate || passed !== undefined) && <p className="text-xs text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button disabled={!!error || busy} onClick={submit} className="cursor-pointer">{busy && <Spinner />}Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
