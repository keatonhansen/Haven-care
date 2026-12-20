import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { CheckCircle2, Flame, Plus, Trash2, XCircle } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import {
  DRILL_RULE, DRILL_SHIFTS, EVAC_ABILITIES, drilledShifts, quarterOf, type DrillShift, type EvacAbility,
} from "@/convex/buildingLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import { dateLabel } from "@/pages/training/_lib/status.ts";

const SHIFT_LABEL: Record<DrillShift, string> = { day: "Day (7am–3pm)", evening: "Evening (3pm–11pm)", night: "Night (11pm–7am)" };
const ABILITY_LABEL: Record<EvacAbility, string> = Object.fromEntries(EVAC_ABILITIES.map((a) => [a.key, a.label])) as Record<EvacAbility, string>;
type Evac = { ability: EvacAbility; note: string };

function DrillDialog({ locationId, onClose }: { locationId: Id<"locations">; onClose: () => void }) {
  const roster = useQuery(api.building.evacuationRoster, { locationId });
  const log = useMutation(api.building.logDrill);
  const [type, setType] = useState<"fire" | "disaster">("fire");
  const [date, setDate] = useState(todayLocal());
  const [shift, setShift] = useState<DrillShift>("day");
  const [conductedBy, setConductedBy] = useState("");
  const [participants, setParticipants] = useState("");
  const [minutes, setMinutes] = useState("");
  const [issues, setIssues] = useState("");
  const [corrective, setCorrective] = useState("");
  const [evac, setEvac] = useState<Record<string, Evac>>({});
  const [busy, setBusy] = useState(false);
  const get = (id: string): Evac => evac[id] ?? { ability: "independent", note: "" };
  const set = (id: string, patch: Partial<Evac>) => setEvac((e) => ({ ...e, [id]: { ...get(id), ...patch } }));
  const missingNote = Object.values(evac).some((e) => e.ability !== "independent" && !e.note.trim());

  const save = async () => {
    setBusy(true);
    try {
      await log({
        locationId, drillType: type, drillDate: date, shift: type === "fire" ? shift : "all", conductedBy,
        participantCount: participants ? Number(participants) : undefined,
        evacuationTimeMinutes: minutes ? Number(minutes) : undefined,
        issues: issues.trim() || undefined,
        correctiveActions: corrective.trim() || undefined,
        evacuations: (roster ?? []).map((r) => ({ leadId: r.leadId, ability: get(r.leadId).ability, note: get(r.leadId).note.trim() || undefined })),
      });
      toast.success("Drill logged");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't log the drill"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Log a drill</DialogTitle>
          <DialogDescription>Fire drills are required every quarter on each shift. Record how every resident evacuated ({DRILL_RULE}).</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {(["fire", "disaster"] as const).map((t) => (
              <Button key={t} variant={type === t ? "default" : "secondary"} onClick={() => setType(t)} className="cursor-pointer">
                {t === "fire" ? "Fire drill" : "Disaster drill"}
              </Button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="dr-date">Date</Label>
              <Input id="dr-date" type="date" value={date} max={todayLocal()} onChange={(e) => setDate(e.target.value)} />
            </div>
            {type === "fire" && (
              <div className="space-y-1.5">
                <Label>Shift</Label>
                <Select value={shift} onValueChange={(v) => setShift(v as DrillShift)}>
                  <SelectTrigger className="cursor-pointer"><SelectValue /></SelectTrigger>
                  <SelectContent>{DRILL_SHIFTS.map((s) => <SelectItem key={s} value={s}>{SHIFT_LABEL[s]}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="dr-by">Ran by</Label>
              <Input id="dr-by" value={conductedBy} onChange={(e) => setConductedBy(e.target.value)} placeholder="Jane Smith, Administrator" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dr-part">Staff and residents taking part</Label>
              <Input id="dr-part" type="number" min={0} value={participants} onChange={(e) => setParticipants(e.target.value)} placeholder="24" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dr-min">Evacuation time (minutes)</Label>
              <Input id="dr-min" type="number" min={0} step="0.5" value={minutes} onChange={(e) => setMinutes(e.target.value)} placeholder="4.5" />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="dr-issues">Problems found</Label>
              <Textarea id="dr-issues" rows={2} value={issues} onChange={(e) => setIssues(e.target.value)} placeholder="East stairwell door slow to release" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dr-fix">Corrective action</Label>
              <Textarea id="dr-fix" rows={2} value={corrective} onChange={(e) => setCorrective(e.target.value)} placeholder="Work order for door closer" />
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Resident evacuation</p>
            <p className="text-xs text-muted-foreground">Everyone starts as "On their own". Change anyone who needed help, and say what help.</p>
            {roster === undefined ? <Skeleton className="h-24 w-full" /> : roster === null || roster.length === 0 ? (
              <p className="text-sm text-muted-foreground">No current residents at this community.</p>
            ) : (
              <div className="rounded-lg border divide-y max-h-80 overflow-y-auto">
                {roster.map((r) => {
                  const e = get(r.leadId);
                  return (
                    <div key={r.leadId} className="p-2 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex-1 min-w-36">
                          <p className="text-sm font-medium">{r.room ? `${r.room} · ` : ""}{r.name}</p>
                          {r.mobility && <p className="text-[11px] text-muted-foreground truncate">{r.mobility}</p>}
                        </div>
                        <Select value={e.ability} onValueChange={(v) => set(r.leadId, { ability: v as EvacAbility })}>
                          <SelectTrigger className="w-40 h-8 cursor-pointer"><SelectValue /></SelectTrigger>
                          <SelectContent>{EVAC_ABILITIES.map((a) => <SelectItem key={a.key} value={a.key}>{a.label}</SelectItem>)}</SelectContent>
                        </Select>
                      </div>
                      {e.ability !== "independent" && (
                        <Input className="h-8 text-sm" value={e.note} onChange={(ev) => set(r.leadId, { note: ev.target.value })} placeholder="Wheelchair, 1 staff assist" />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button disabled={!conductedBy.trim() || !date || missingNote || busy} onClick={save} className="cursor-pointer">{busy && <Spinner />}Log drill</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Quarter-by-shift fire drill grid plus the drill log for one community. */
export default function DrillLog({ locationId }: { locationId: Id<"locations"> | undefined }) {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const data = useQuery(api.building.listDrills, { locationId, year });
  const me = useQuery(api.users.getCurrentUser);
  const remove = useMutation(api.building.deleteDrill);
  const { confirm, ConfirmDialog } = useConfirm();
  const [adding, setAdding] = useState(false);

  if (data === undefined) return <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}</div>;
  if (data === null || !data.locationId) return <p className="text-sm text-muted-foreground">Pick a community to see its log.</p>;
  const canDelete = me?.role === "admin" || me?.role === "corporate";
  const currentQ = quarterOf(todayLocal());
  const disasters = data.drills.filter((d) => d.drillType === "disaster").length;

  const onDelete = async (id: Id<"fire_drills">) => {
    if (!(await confirm({ title: "Delete this drill?", description: "It will no longer count toward the schedule.", confirmLabel: "Delete", destructive: true }))) return;
    try {
      await remove({ id });
      toast.success("Drill deleted");
    } catch (err) {
      toast.error(errorText(err, "Couldn't delete"));
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => setYear((y) => y - 1)} className="cursor-pointer">{year - 1}</Button>
          <span className="px-3 py-1 rounded-md bg-primary/10 text-primary text-sm font-medium">{year}</span>
          <Button size="sm" variant="ghost" onClick={() => setYear((y) => y + 1)} disabled={year >= thisYear} className="cursor-pointer">{year + 1}</Button>
        </div>
        <div className="flex-1" />
        <Button size="sm" onClick={() => setAdding(true)} className="cursor-pointer"><Plus className="w-4 h-4" />Log drill</Button>
      </div>

      <div className="rounded-xl border bg-card p-3 overflow-x-auto">
        <p className="text-sm font-medium flex items-center gap-1.5 pb-2"><Flame className="w-4 h-4 text-orange-700" />Fire drills by shift · {DRILL_RULE}</p>
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="text-left py-1.5 pr-3 font-medium text-muted-foreground">Shift</th>
              {[1, 2, 3, 4].map((q) => <th key={q} className={cn("py-1.5 px-2 font-medium", year === thisYear && q === currentQ ? "text-primary" : "text-muted-foreground")}>Q{q}</th>)}
            </tr>
          </thead>
          <tbody>
            {DRILL_SHIFTS.map((s) => (
              <tr key={s} className="border-t">
                <td className="py-2 pr-3 capitalize">{s}</td>
                {[1, 2, 3, 4].map((q) => {
                  const done = drilledShifts(data.drills, year, q).has(s);
                  const future = year === thisYear && q > currentQ;
                  const current = year === thisYear && q === currentQ;
                  return (
                    <td key={q} className="py-2 px-2 text-center">
                      {done ? <CheckCircle2 className="w-5 h-5 mx-auto text-emerald-700 dark:text-emerald-400" aria-label="Done" />
                        : future ? <span className="text-muted-foreground">–</span>
                        : current ? <span className="text-xs text-amber-700 dark:text-amber-400">due</span>
                        : <XCircle className="w-5 h-5 mx-auto text-red-700" aria-label="Missed" />}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-muted-foreground pt-2">Disaster drills this year: {disasters} of 2</p>
      </div>

      {data.drills.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-6">No drills logged for {year}.</p>
      ) : (
        <div className="space-y-2">
          {data.drills.map((d) => {
            const helped = (d.evacuations ?? []).filter((e) => e.ability !== "independent");
            return (
              <div key={d._id} className="rounded-xl border bg-card p-3 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary">{d.drillType === "fire" ? "Fire" : "Disaster"}</Badge>
                  <p className="text-sm font-medium flex-1">{dateLabel(d.drillDate)}{d.shift !== "all" ? ` · ${d.shift} shift` : ""}</p>
                  {canDelete && (
                    <Button size="icon" variant="ghost" className="h-7 w-7 cursor-pointer" onClick={() => onDelete(d._id)} aria-label="Delete drill">
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  Ran by {d.conductedBy}
                  {d.participantCount != null ? ` · ${d.participantCount} taking part` : ""}
                  {d.evacuationTimeMinutes != null ? ` · ${d.evacuationTimeMinutes} min to evacuate` : ""}
                </p>
                {d.evacuations ? (
                  <p className="text-xs">
                    {d.evacuations.length - helped.length} of {d.evacuations.length} residents evacuated on their own
                    {helped.length > 0 && <span className="text-muted-foreground">. {helped.map((h) => `${h.name} (${ABILITY_LABEL[h.ability].toLowerCase()}${h.note ? `: ${h.note}` : ""})`).join("; ")}</span>}
                  </p>
                ) : (
                  <p className="text-xs text-amber-700 dark:text-amber-400">No resident evacuation recorded</p>
                )}
                {d.issues && <p className="text-xs"><span className="text-muted-foreground">Problems:</span> {d.issues}</p>}
                {d.correctiveActions && <p className="text-xs"><span className="text-muted-foreground">Fix:</span> {d.correctiveActions}</p>}
              </div>
            );
          })}
        </div>
      )}
      {adding && <DrillDialog locationId={data.locationId} onClose={() => setAdding(false)} />}
      {ConfirmDialog}
    </div>
  );
}
