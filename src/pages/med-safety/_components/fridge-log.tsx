import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { subDays } from "date-fns";
import { toast } from "sonner";
import { FileDown, Plus, Thermometer } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { FRIDGE_MAX_F, FRIDGE_MIN_F, fridgeInRange } from "@/convex/medOversightLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText, fromLocalInput, todayLocal, toLocalInput } from "@/pages/time-clock/_lib/format.ts";
import { printFridgeLog } from "../_lib/fridge-print.ts";
import { runPdf } from "@/lib/pdf.ts";

const DAYS = 30;
const OK = "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400";
const BAD = "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400";

function ReadingDialog({ locationId, fridges, onClose }: { locationId: Id<"locations">; fridges: string[]; onClose: () => void }) {
  const record = useMutation(api.medOversight.recordFridgeTemp);
  const [fridge, setFridge] = useState(fridges[0] ?? "");
  const [at, setAt] = useState(() => toLocalInput(new Date().toISOString()));
  const [temp, setTemp] = useState("");
  const [action, setAction] = useState("");
  const [busy, setBusy] = useState(false);
  const num = temp.trim() ? Number(temp) : null;
  const valid = num !== null && Number.isFinite(num);
  const outOfRange = valid && !fridgeInRange(num);
  const iso = fromLocalInput(at);

  const save = async () => {
    if (!valid || !iso) return;
    setBusy(true);
    try {
      const res = await record({ locationId, fridgeName: fridge, readingAt: iso, tempF: num, actionTaken: action.trim() || undefined });
      if (res.inRange) toast.success("Reading saved");
      else toast.warning("Out-of-range reading saved. Nurses were alerted.");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the reading"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Fridge temperature</DialogTitle>
          <DialogDescription>Safe range is {FRIDGE_MIN_F}–{FRIDGE_MAX_F} °F.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="fr-name">Refrigerator</Label>
            <Input id="fr-name" list="fridge-names" value={fridge} onChange={(e) => setFridge(e.target.value)} placeholder="Med room fridge" />
            <datalist id="fridge-names">{fridges.map((f) => <option key={f} value={f} />)}</datalist>
          </div>
          <div className="grid gap-3 grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="fr-temp">Temperature (°F)</Label>
              <Input id="fr-temp" type="number" step="0.1" inputMode="decimal" value={temp} onChange={(e) => setTemp(e.target.value)} placeholder="40" autoFocus />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fr-at">Time</Label>
              <Input id="fr-at" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
            </div>
          </div>
          {outOfRange && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-red-700 dark:text-red-400">Out of range. Describe what you did.</p>
              <Textarea rows={2} value={action} onChange={(e) => setAction(e.target.value)} placeholder="Adjusted thermostat, rechecked in 30 min, called pharmacy about insulin" />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button disabled={!fridge.trim() || !valid || !iso || (outOfRange && !action.trim()) || busy} onClick={save} className="cursor-pointer">
            {busy && <Spinner />}Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Daily medication refrigerator temperatures per community. */
export default function FridgeLog() {
  const locations = useQuery(api.locations.list, {});
  const [picked, setPicked] = useState<Id<"locations"> | undefined>(undefined);
  const [since] = useState(() => subDays(new Date(), DAYS).toISOString());
  const data = useQuery(api.medOversight.listFridgeTemps, { locationId: picked, sinceIso: since });
  const [adding, setAdding] = useState(false);

  if (data === undefined) return <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>;
  if (data === null) return null;
  const locationId = data.locationId;
  const locationName = locations?.find((l) => l._id === locationId)?.name ?? "";
  const today = todayLocal();
  const isToday = (iso: string) => toLocalInput(iso).slice(0, 10) === today;
  const missingToday = data.fridges.filter((f) => !data.readings.some((r) => r.fridgeName === f && isToday(r.readingAt)));
  const outCount = data.readings.filter((r) => !r.inRange).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {data.isCorporate && (
          <Select value={locationId ?? undefined} onValueChange={(v) => setPicked(v as Id<"locations">)}>
            <SelectTrigger className="w-48 cursor-pointer"><SelectValue placeholder="Pick a community" /></SelectTrigger>
            <SelectContent>{(locations ?? []).map((l) => <SelectItem key={l._id} value={l._id}>{l.name}</SelectItem>)}</SelectContent>
          </Select>
        )}
        <div className="flex-1" />
        {data.readings.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => runPdf(() => printFridgeLog(data.readings, locationName))} className="cursor-pointer">
            <FileDown className="w-4 h-4" />Print
          </Button>
        )}
        {locationId && <Button size="sm" onClick={() => setAdding(true)} className="cursor-pointer"><Plus className="w-4 h-4" />Log temperature</Button>}
      </div>

      {!locationId ? (
        <p className="text-sm text-muted-foreground">Pick a community to see its fridge log.</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border bg-card p-3">
              <p className="text-xs text-muted-foreground">Safe range</p>
              <p className="text-lg font-semibold tabular-nums">{FRIDGE_MIN_F}–{FRIDGE_MAX_F} °F</p>
            </div>
            <div className="rounded-xl border bg-card p-3">
              <p className="text-xs text-muted-foreground">Not logged today</p>
              <p className={cn("text-lg font-semibold", missingToday.length > 0 && "text-amber-700 dark:text-amber-400")}>
                {data.fridges.length === 0 ? "None set up" : missingToday.length === 0 ? "All logged" : missingToday.join(", ")}
              </p>
            </div>
            <div className="rounded-xl border bg-card p-3">
              <p className="text-xs text-muted-foreground">Out of range, last {DAYS} days</p>
              <p className={cn("text-lg font-semibold tabular-nums", outCount > 0 && "text-red-700 dark:text-red-400")}>{outCount}</p>
            </div>
          </div>

          {data.readings.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon"><Thermometer /></EmptyMedia>
                <EmptyTitle>No readings yet</EmptyTitle>
                <EmptyDescription>Log each medication fridge at least once a day.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="border rounded-xl bg-card divide-y overflow-hidden">
              {data.readings.map((r) => (
                <div key={r._id} className="flex items-start gap-3 px-4 py-2.5">
                  <Thermometer className={cn("w-4 h-4 mt-0.5 shrink-0", r.inRange ? "text-muted-foreground" : "text-red-700 dark:text-red-400")} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{r.fridgeName}</p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(r.readingAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} · {r.recordedByName}
                    </p>
                    {r.actionTaken && <p className="text-xs italic text-muted-foreground">{r.actionTaken}</p>}
                  </div>
                  <Badge className={cn("tabular-nums", r.inRange ? OK : BAD)}>{r.tempF} °F</Badge>
                </div>
              ))}
            </div>
          )}
        </>
      )}
      {adding && locationId && <ReadingDialog locationId={locationId} fridges={data.fridges} onClose={() => setAdding(false)} />}
    </div>
  );
}
