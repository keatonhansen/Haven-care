import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { AlertTriangle, CheckCircle2, Settings2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { COVERAGE_RULES, type FacilityType, type Gap } from "@/convex/coverageLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { formatTime } from "../_lib/format.ts";

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const gapLabel = (g: Gap) => (g.start === "00:00" && g.end === "24:00" ? "all day" : `${formatTime(g.start)} – ${g.end === "24:00" ? "midnight" : formatTime(g.end)}`);

function SettingsDialog({ locationId, facilityType, hasSecureUnit, onClose }: {
  locationId: Id<"locations">; facilityType: FacilityType; hasSecureUnit: boolean; onClose: () => void;
}) {
  const update = useMutation(api.locations.update);
  const [type, setType] = useState<FacilityType>(facilityType);
  const [secure, setSecure] = useState(hasSecureUnit);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await update({ id: locationId, facilityType: type, hasSecureUnit: secure });
      toast.success("Coverage rules updated");
      onClose();
    } catch (e) {
      toast.error(errorText(e, "Couldn't save"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Coverage rules for this community</DialogTitle>
          <DialogDescription>These decide which staffing checks run on the schedule.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>License type</Label>
            <Select value={type} onValueChange={(v) => setType(v as FacilityType)}>
              <SelectTrigger className="cursor-pointer"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="type_ii">Type II (CNA on duty 24 hours)</SelectItem>
                <SelectItem value="type_i">Type I</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <label className="flex items-center justify-between gap-3 rounded-lg bg-muted px-3 py-2.5 text-sm cursor-pointer">
            <span>Has a memory care / secure unit</span>
            <Switch checked={secure} onCheckedChange={setSecure} />
          </label>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={save} disabled={busy} className="cursor-pointer">{busy && <Spinner />}Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Warns about hours in the week with no CNA, no CPR-trained staff, or nobody in the secure unit. */
export default function CoverageGaps({ weekStart, locationId }: { weekStart: string; locationId?: Id<"locations"> }) {
  const data = useQuery(api.coverage.forWeek, { weekStart, locationId });
  const [settings, setSettings] = useState(false);

  if (data === undefined) return <Skeleton className="h-24 w-full" />;
  if (data === null) return null;

  // One line per rule: "No certified nurse aide: Mon all day · Tue 3:00 PM – midnight"
  const problems = data.rules.flatMap((k) => {
    const days = data.days.flatMap((d, i) => (d.gaps[k].length ? [`${DAY_NAMES[i]} ${d.gaps[k].map(gapLabel).join(", ")}`] : []));
    if (days.length === 0) return [];
    const allWeek = days.length === 7 && data.days.every((d) => d.gaps[k].length === 1 && gapLabel(d.gaps[k][0]) === "all day");
    return [{ kind: k, text: allWeek ? "all week" : days.join(" · ") }];
  });

  return (
    <div className={cn("rounded-xl border p-4 space-y-3", problems.length ? "border-amber-400/60 bg-amber-50/60 dark:bg-amber-950/20" : "bg-card")}>
      <div className="flex flex-wrap items-start gap-2">
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-sm flex items-center gap-1.5">
            {problems.length ? <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400" /> : <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />}
            Safety coverage · {data.locationName}
          </p>
          <p className="text-xs text-muted-foreground">
            {data.facilityType === "type_ii" ? "Type II" : "Type I"}{data.hasSecureUnit ? " with memory care" : ""} · checked every hour of the week
          </p>
        </div>
        {data.canEditSettings && (
          <Button size="sm" variant="ghost" onClick={() => setSettings(true)} className="cursor-pointer"><Settings2 className="w-4 h-4" />Rules</Button>
        )}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {data.days.map((d, i) => {
          const bad = data.rules.some((k) => d.gaps[k].length > 0);
          return (
            <div key={d.date} className={cn("rounded-md py-1.5 text-center text-[11px] font-medium", bad ? "bg-amber-200/70 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200" : "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300")}>
              {DAY_NAMES[i]}
            </div>
          );
        })}
      </div>

      {problems.length === 0 ? (
        <p className="text-sm flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="w-4 h-4" />Every hour this week is covered.</p>
      ) : (
        <ul className="space-y-1.5">
          {problems.map((p) => (
            <li key={p.kind} className="text-sm">
              <span className="font-medium">No {COVERAGE_RULES[p.kind].short}:</span> {p.text}
              <span className="text-[11px] text-muted-foreground"> · {COVERAGE_RULES[p.kind].rule}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[11px] text-muted-foreground">
        CPR counts only with a current CPR / First Aid certificate on file. Mark memory care shifts with "Works in memory care unit" when adding a shift.
      </p>
      {settings && (
        <SettingsDialog locationId={data.locationId} facilityType={data.facilityType} hasSecureUnit={data.hasSecureUnit} onClose={() => setSettings(false)} />
      )}
    </div>
  );
}
