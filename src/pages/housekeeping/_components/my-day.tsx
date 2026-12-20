import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { format } from "date-fns";
import { toast } from "sonner";
import { CheckCircle2, Circle, UserX } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Absence, PlannerApartment, PlannerData } from "@/convex/housekeepingSections.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Progress } from "@/components/ui/progress.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { ABSENCE_REASONS, labelOf, SECTION_COLORS, workFor, type Draft } from "../_lib/sections.ts";
import RoomCard from "./room-card.tsx";

type Props = { data: PlannerData; draft: Draft; absences: Absence[]; canEditPlan: boolean };

/** Who is out today. Planners mark absences; their rooms move to whoever has the lightest day. */
function Attendance({ data, draft, date, out }: { data: PlannerData; draft: Draft; date: string; out: Map<number, string> }) {
  const setAbsence = useMutation(api.housekeepingSections.setAbsence);
  const [busy, setBusy] = useState<number | null>(null);
  const run = async (section: number, reason: string | null) => {
    setBusy(section);
    try {
      await setAbsence({ locationId: data.locationId, date, section, reason });
    } catch (err) {
      toast.error(errorText(err, "Couldn't update attendance"));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card className="py-4">
      <CardContent className="px-4 space-y-2">
        <p className="text-sm font-medium flex items-center gap-1.5"><UserX className="w-4 h-4 text-primary" />Who's out today</p>
        <div className="flex flex-wrap gap-2">
          {draft.sections.map((_, i) => {
            const reason = out.get(i);
            return (
              <div key={i} className="flex items-center gap-1">
                <Button
                  size="sm"
                  variant={reason ? "destructive" : "secondary"}
                  disabled={busy === i}
                  className="cursor-pointer"
                  onClick={() => run(i, reason ? null : ABSENCE_REASONS[0])}
                >
                  {busy === i && <Spinner />}{labelOf(draft, i)}{reason ? ": out" : ""}
                </Button>
                {reason && (
                  <Select value={reason} onValueChange={(v) => run(i, v)}>
                    <SelectTrigger className="h-8 w-28 cursor-pointer" aria-label="Reason"><SelectValue /></SelectTrigger>
                    <SelectContent>{ABSENCE_REASONS.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
                  </Select>
                )}
              </div>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground">Tap a name to mark them out. Their apartments and common areas are shared out to the others.</p>
      </CardContent>
    </Card>
  );
}

export default function MyDay({ data, draft, absences, canEditPlan }: Props) {
  const [date, setDate] = useState(() => format(new Date(), "yyyy-MM-dd"));
  const mine = draft.sections.findIndex((s) => s.staffId === data.myId);
  const [picked, setPicked] = useState<number | null>(null);
  const section = Math.min(picked ?? (mine >= 0 ? mine : 0), draft.sections.length - 1);

  const rows = useQuery(api.housekeeping.board, { date, locationId: data.locationId });
  const zoneLogs = useQuery(api.housekeepingSections.zoneDay, { locationId: data.locationId, date });
  const markZone = useMutation(api.housekeepingSections.markZone);
  const [zoneBusy, setZoneBusy] = useState<string | null>(null);

  const { work, out } = useMemo(() => workFor(draft, data.apartments, date, absences), [draft, data.apartments, date, absences]);
  const w = work[section];
  const isOut = out.get(section);

  const cover = new Map(w.coverRooms.map((c) => [c.item.roomNumber, c.from]));
  const myApts: PlannerApartment[] = [...w.rooms, ...w.coverRooms.map((c) => c.item)];
  const aptSet = new Set(myApts.map((a) => a.roomNumber));
  const myRows = (rows ?? []).filter((r) => r.unitNumber && aptSet.has(r.unitNumber.trim()) && (r.cleaningDue || r.laundryDue));
  const zones = [...w.zones.map((z) => ({ zone: z, from: null as number | null })), ...w.coverZones.map((z) => ({ zone: z.zone, from: z.from }))];
  const zoneDone = new Map((zoneLogs ?? []).map((l) => [l.zone, l]));

  const tasks = myRows.reduce((n, r) => n + (r.cleaningDue ? 1 : 0) + (r.laundryDue ? 1 : 0), 0) + zones.length;
  const finished = myRows.reduce((n, r) => n + (r.cleaningDue && r.cleaning ? 1 : 0) + (r.laundryDue && r.laundry ? 1 : 0), 0) + zones.filter((z) => zoneDone.has(z.zone)).length;
  const percent = tasks ? Math.round((finished / tasks) * 100) : 0;

  const toggleZone = async (zone: string) => {
    setZoneBusy(zone);
    try {
      await markZone({ locationId: data.locationId, date, zone, done: !zoneDone.has(zone) });
    } catch (err) {
      toast.error(errorText(err, "Couldn't save"));
    } finally {
      setZoneBusy(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={String(section)} onValueChange={(v) => setPicked(Number(v))}>
          <SelectTrigger className="w-52 h-11 cursor-pointer"><SelectValue /></SelectTrigger>
          <SelectContent>
            {draft.sections.map((_, i) => <SelectItem key={i} value={String(i)}>{labelOf(draft, i)}{i === mine ? " (you)" : ""}</SelectItem>)}
          </SelectContent>
        </Select>
        <Input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-44 h-11" aria-label="Day" />
      </div>

      {canEditPlan && <Attendance data={data} draft={draft} date={date} out={out} />}

      {isOut ? (
        <Card className="py-6"><CardContent className="px-4 text-center text-sm text-muted-foreground">{labelOf(draft, section)} is out ({isOut}). Their rooms are covered by the others.</CardContent></Card>
      ) : (
        <>
          <Card className="py-4 gap-0 overflow-hidden">
            <CardContent className="px-4 space-y-3">
              <div className="flex items-end justify-between">
                <div>
                  <p className={cn("text-sm font-medium", SECTION_COLORS[section].text)}>{labelOf(draft, section)}</p>
                  <p className="text-3xl font-bold leading-tight">{rows === undefined ? "–" : `${percent}%`}</p>
                </div>
                <p className="text-sm text-muted-foreground">{finished} of {tasks} done</p>
              </div>
              <Progress value={percent} className="h-2.5" />
            </CardContent>
          </Card>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Common areas, do these first</h3>
            {zones.length === 0 ? (
              <p className="text-sm text-muted-foreground">No common areas in this section.</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {zones.map(({ zone, from }) => {
                  const log = zoneDone.get(zone);
                  return (
                    <button
                      key={zone}
                      type="button"
                      onClick={() => toggleZone(zone)}
                      disabled={zoneBusy === zone || zoneLogs === undefined}
                      className={cn("flex items-center gap-3 rounded-lg border p-3 text-left cursor-pointer hover:border-primary transition-colors", log && "bg-muted/50")}
                    >
                      {zoneBusy === zone ? <Spinner /> : log ? <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" /> : <Circle className="w-5 h-5 text-muted-foreground shrink-0" />}
                      <span className="min-w-0">
                        <span className={cn("block text-sm font-medium", log && "line-through text-muted-foreground")}>{zone}</span>
                        <span className="block text-xs text-muted-foreground">
                          {log ? `${log.completedByName}, ${format(new Date(log.completedAt), "h:mm a")}` : from !== null ? `Covering for ${labelOf(draft, from)}` : "Tap when done"}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Apartments</h3>
            {rows === undefined ? (
              <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-28 w-full" />)}</div>
            ) : myRows.length === 0 ? (
              <p className="text-sm text-muted-foreground">No apartments scheduled in this section on this day.</p>
            ) : (
              <div className="space-y-3">
                {myRows.map((r) => {
                  const from = cover.get(r.unitNumber?.trim() ?? "");
                  return (
                    <div key={r.leadId} className="space-y-1">
                      {from !== undefined && <Badge variant="secondary" className="text-amber-700 dark:text-amber-300">Covering for {labelOf(draft, from)}</Badge>}
                      <RoomCard row={r} date={date} canEditPlan={canEditPlan} />
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
