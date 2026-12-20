import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { subDays } from "date-fns";
import { toast } from "sonner";
import { Droplets, Plus } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { WATER_MAX_F, WATER_MIN_F, WATER_POLICY_DAYS, WATER_RULE, waterInRange } from "@/convex/buildingLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText, fromLocalInput, toLocalInput } from "@/pages/time-clock/_lib/format.ts";

const DAYS = 60;
const OK = "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400";
const BAD = "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400";

function ReadingDialog({ locationId, areas, onClose }: { locationId: Id<"locations">; areas: string[]; onClose: () => void }) {
  const record = useMutation(api.building.recordWaterTemp);
  const [area, setArea] = useState(areas[0] ?? "");
  const [at, setAt] = useState(() => toLocalInput(new Date().toISOString()));
  const [temp, setTemp] = useState("");
  const [action, setAction] = useState("");
  const [busy, setBusy] = useState(false);
  const num = temp.trim() ? Number(temp) : null;
  const valid = num !== null && Number.isFinite(num);
  const outOfRange = valid && !waterInRange(num);
  const iso = fromLocalInput(at);

  const save = async () => {
    if (!valid || !iso) return;
    setBusy(true);
    try {
      const res = await record({ locationId, area, readingAt: iso, tempF: num, actionTaken: action.trim() || undefined });
      if (res.inRange) toast.success("Reading saved");
      else toast.warning("Out-of-range reading saved");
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
          <DialogTitle>Hot water temperature</DialogTitle>
          <DialogDescription>Run the tap for a minute, then measure. Safe range is {WATER_MIN_F}–{WATER_MAX_F} °F.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="wt-area">Where</Label>
            <Input id="wt-area" list="water-areas" value={area} onChange={(e) => setArea(e.target.value)} placeholder="Room 112 sink" />
            <datalist id="water-areas">{areas.map((a) => <option key={a} value={a} />)}</datalist>
          </div>
          <div className="grid gap-3 grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="wt-temp">Temperature (°F)</Label>
              <Input id="wt-temp" type="number" step="0.1" inputMode="decimal" value={temp} onChange={(e) => setTemp(e.target.value)} placeholder="112" autoFocus />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wt-at">Time</Label>
              <Input id="wt-at" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
            </div>
          </div>
          {outOfRange && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-red-700 dark:text-red-400">
                {num > WATER_MAX_F ? "Too hot, scald risk." : "Too cool."} Describe what you did.
              </p>
              <Textarea rows={2} value={action} onChange={(e) => setAction(e.target.value)} placeholder="Turned down mixing valve, posted warning, rechecked in 1 hour" />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button disabled={!area.trim() || !valid || !iso || (outOfRange && !action.trim()) || busy} onClick={save} className="cursor-pointer">
            {busy && <Spinner />}Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Hot water temperature checks for resident and public areas. */
export default function WaterLog({ locationId }: { locationId: Id<"locations"> | undefined }) {
  const [since] = useState(() => subDays(new Date(), DAYS).toISOString());
  const data = useQuery(api.building.listWaterTemps, { locationId, sinceIso: since });
  const [adding, setAdding] = useState(false);

  if (data === undefined) return <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>;
  if (data === null || !data.locationId) return <p className="text-sm text-muted-foreground">Pick a community to see its log.</p>;
  const last = data.readings[0];
  const weekAgo = subDays(new Date(), WATER_POLICY_DAYS).toISOString();
  const late = !last || last.readingAt < weekAgo;
  const outCount = data.readings.filter((r) => !r.inRange).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex-1 text-sm text-muted-foreground">
          Hot water at resident and public fixtures must stay {WATER_MIN_F}–{WATER_MAX_F} °F ({WATER_RULE}). Check at least weekly.
        </p>
        <Button size="sm" onClick={() => setAdding(true)} className="cursor-pointer"><Plus className="w-4 h-4" />Log temperature</Button>
      </div>
      <div className="grid gap-3 grid-cols-2">
        <div className="rounded-xl border bg-card p-3">
          <p className="text-xs text-muted-foreground">Last check</p>
          <p className={cn("text-lg font-semibold", late && "text-amber-700 dark:text-amber-400")}>
            {last ? new Date(last.readingAt).toLocaleDateString(undefined, { dateStyle: "medium" }) : "Never"}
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
            <EmptyMedia variant="icon"><Droplets /></EmptyMedia>
            <EmptyTitle>No readings yet</EmptyTitle>
            <EmptyDescription>Check a few sinks and tubs each week, rotating through the building.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="border rounded-xl bg-card divide-y overflow-hidden">
          {data.readings.map((r) => (
            <div key={r._id} className="flex items-start gap-3 px-4 py-2.5">
              <Droplets className={cn("w-4 h-4 mt-0.5 shrink-0", r.inRange ? "text-muted-foreground" : "text-red-700 dark:text-red-400")} />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate">{r.area}</p>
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
      {adding && <ReadingDialog locationId={data.locationId} areas={data.areas} onClose={() => setAdding(false)} />}
    </div>
  );
}
