import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "convex/react";
import {
  addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameMonth, startOfMonth, startOfWeek, subMonths,
} from "date-fns";
import { CalendarHeart, ChevronLeft, ChevronRight, Plus, Stethoscope } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { OUTSIDE_VISIT_LABELS, visitState } from "@/convex/outsideVisitLogic.ts";
import type { OutsideVisitType } from "@/convex/outsideVisitLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import CommunityPicker from "@/components/community-picker.tsx";
import OutcomeDialog from "@/components/outside-visits/outcome-dialog.tsx";
import VisitCard from "@/components/outside-visits/visit-card.tsx";
import VisitDialog from "@/components/outside-visits/visit-dialog.tsx";
import { localDay, timeLabel } from "@/components/outside-visits/visit-lib.ts";
import type { Visit } from "@/components/outside-visits/visit-lib.ts";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { usePermissions } from "@/hooks/use-permissions.ts";
import { localToday } from "@/lib/day.ts";
import { VISIT_TYPE_COLORS } from "@/lib/outside-visits.ts";
import { cn } from "@/lib/utils.ts";
import ProviderConnection from "./_components/provider-connection.tsx";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Outside doctor, dental, eye and hearing visits for a community, with the rides that get residents there. */
export default function OutsideAppointmentsPage() {
  const { homeId, choose } = useHomeCommunity();
  const [picked, setPicked] = useState<Id<"locations"> | null>(null);
  const locationId = picked ?? homeId;
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [booking, setBooking] = useState<{ day?: string } | null>(null);
  const [editing, setEditing] = useState<Visit | null>(null);
  const [recording, setRecording] = useState<Visit | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const perms = usePermissions();
  const canProviders = perms.can("provider_handoff", "edit");
  const tab = canProviders && searchParams.get("tab") === "providers" ? "providers" : "calendar";
  const setTab = (t: string) => setSearchParams(t === "calendar" ? {} : { tab: t }, { replace: true });

  const days = useMemo(() => eachDayOfInterval({ start: startOfWeek(month), end: endOfWeek(endOfMonth(month)) }), [month]);
  const range = useMemo(
    () => ({ start: days[0].toISOString(), end: new Date(days[days.length - 1].getTime() + 86_400_000).toISOString() }),
    [days],
  );
  const data = useQuery(api.outsideVisits.range, tab === "calendar" ? { locationId, ...range } : "skip");
  // Read once per render; the list refreshes whenever a visit changes
  const nowIso = new Date().toISOString();
  const today = localToday();

  const byDay = useMemo(() => {
    const map = new Map<string, Visit[]>();
    for (const v of data?.visits ?? []) {
      const key = localDay(v.startTime);
      map.set(key, [...(map.get(key) ?? []), v]);
    }
    for (const list of map.values()) list.sort((a, b) => a.startTime.localeCompare(b.startTime));
    return map;
  }, [data]);

  const visits = data?.visits ?? [];
  const needsOutcome = visits.filter((v) => visitState(v.status, v.endTime, nowIso) === "needs_outcome");
  const upcoming = visits.filter((v) => v.status === "scheduled" && v.startTime >= nowIso).sort((a, b) => a.startTime.localeCompare(b.startTime));
  const stats = [
    { label: "Upcoming", value: upcoming.length },
    { label: "Upcoming without a ride", value: upcoming.filter((v) => !v.ride).length, warn: true },
    { label: "Need an outcome", value: needsOutcome.length, warn: true },
    { label: "Follow-ups requested", value: visits.filter((v) => v.followUpOn).length },
  ];

  const list = selectedDay ? (byDay.get(selectedDay) ?? []) : [...needsOutcome, ...upcoming];

  return (
    <div className="h-full overflow-auto">
      <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2"><CalendarHeart className="w-6 h-6 text-teal-700" />Outside Appointments</h1>
            <p className="text-sm text-muted-foreground">Doctor, dental, eye and hearing visits, and the rides that get residents there.</p>
          </div>
          <div className="flex items-center gap-2">
            <CommunityPicker value={locationId ?? null} onChange={(id) => { setPicked(id); choose(id); }} />
            <Button size="sm" onClick={() => setBooking({ day: selectedDay ?? undefined })} disabled={!data || tab !== "calendar"} className="cursor-pointer">
              <Plus className="w-4 h-4" />Book visit
            </Button>
          </div>
        </div>

        {canProviders && (
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList>
              <TabsTrigger value="calendar" className="cursor-pointer">Calendar</TabsTrigger>
              <TabsTrigger value="providers" className="cursor-pointer">Provider Connection</TabsTrigger>
            </TabsList>
          </Tabs>
        )}

        {tab === "providers" ? (
          <ProviderConnection locationId={locationId ?? undefined} />
        ) : data === undefined ? (
          <div className="grid lg:grid-cols-[1fr_380px] gap-4">
            <Skeleton className="h-[520px] w-full" />
            <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-32 w-full" />)}</div>
          </div>
        ) : data === null ? (
          <p className="text-sm text-muted-foreground">Pick a community to see its appointments.</p>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {stats.map((s) => (
                <Card key={s.label} className="py-4">
                  <CardContent className="px-4">
                    <p className={cn("text-2xl font-semibold tabular-nums", s.warn && s.value > 0 && "text-amber-700 dark:text-amber-400")}>{s.value}</p>
                    <p className="text-xs text-muted-foreground">{s.label}</p>
                  </CardContent>
                </Card>
              ))}
            </div>

            <div className="grid lg:grid-cols-[1fr_380px] gap-4 items-start">
              <div className="rounded-xl border bg-card p-2 sm:p-4">
                <div className="flex items-center justify-between pb-3">
                  <Button size="icon" variant="ghost" onClick={() => setMonth(subMonths(month, 1))} className="cursor-pointer" aria-label="Previous month"><ChevronLeft className="w-4 h-4" /></Button>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{format(month, "MMMM yyyy")}</span>
                    {!isSameMonth(month, new Date()) && (
                      <Button size="sm" variant="ghost" onClick={() => setMonth(startOfMonth(new Date()))} className="cursor-pointer h-7">Today</Button>
                    )}
                  </div>
                  <Button size="icon" variant="ghost" onClick={() => setMonth(addMonths(month, 1))} className="cursor-pointer" aria-label="Next month"><ChevronRight className="w-4 h-4" /></Button>
                </div>
                <div className="grid grid-cols-7 text-center text-[11px] font-medium text-muted-foreground pb-1">
                  {WEEKDAYS.map((d) => <div key={d}>{d}</div>)}
                </div>
                <div className="grid grid-cols-7 gap-px bg-border rounded-lg overflow-hidden">
                  {days.map((d) => {
                    const key = format(d, "yyyy-MM-dd");
                    const dayVisits = byDay.get(key) ?? [];
                    const selected = key === selectedDay;
                    return (
                      <button
                        key={key}
                        onClick={() => setSelectedDay(selected ? null : key)}
                        className={cn(
                          "bg-card min-h-[58px] sm:min-h-[92px] p-1 sm:p-1.5 text-left align-top transition-colors hover:bg-muted/60 cursor-pointer",
                          !isSameMonth(d, month) && "opacity-40",
                          selected && "bg-primary/10 hover:bg-primary/10",
                        )}
                      >
                        <span className={cn("inline-flex w-6 h-6 items-center justify-center rounded-full text-xs font-medium", key === today && "bg-primary text-primary-foreground")}>
                          {format(d, "d")}
                        </span>
                        <div className="hidden sm:block space-y-0.5 pt-0.5">
                          {dayVisits.slice(0, 3).map((v) => (
                            <div key={v._id} className={cn("truncate rounded border px-1 py-0.5 text-[10px] leading-tight", VISIT_TYPE_COLORS[v.type as OutsideVisitType], v.status !== "scheduled" && "opacity-60 line-through decoration-1")}>
                              {timeLabel(v.startTime)} {v.residentName?.split(" ")[0]}
                            </div>
                          ))}
                          {dayVisits.length > 3 && <div className="text-[10px] text-muted-foreground px-1">+{dayVisits.length - 3} more</div>}
                        </div>
                        {dayVisits.length > 0 && (
                          <div className="sm:hidden flex flex-wrap gap-0.5 pt-1 justify-center">
                            {dayVisits.slice(0, 4).map((v) => <span key={v._id} className={cn("w-1.5 h-1.5 rounded-full border", VISIT_TYPE_COLORS[v.type as OutsideVisitType])} />)}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
                <div className="flex flex-wrap gap-2 pt-3">
                  {(Object.keys(OUTSIDE_VISIT_LABELS) as OutsideVisitType[]).map((t) => (
                    <span key={t} className={cn("rounded border px-2 py-0.5 text-[11px]", VISIT_TYPE_COLORS[t])}>{OUTSIDE_VISIT_LABELS[t]}</span>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-semibold">
                    {selectedDay ? format(new Date(`${selectedDay}T12:00:00`), "EEEE, MMMM d") : "Needs attention and upcoming"}
                  </h2>
                  {selectedDay && <Button size="sm" variant="ghost" onClick={() => setSelectedDay(null)} className="cursor-pointer">Show all</Button>}
                </div>
                {list.length === 0 ? (
                  <Empty className="border rounded-xl">
                    <EmptyHeader>
                      <EmptyMedia variant="icon"><Stethoscope /></EmptyMedia>
                      <EmptyTitle>{selectedDay ? "No visits this day" : "No upcoming visits"}</EmptyTitle>
                      <EmptyDescription>Book a resident's next doctor, dental, eye or hearing visit.</EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent>
                      <Button size="sm" onClick={() => setBooking({ day: selectedDay ?? undefined })} className="cursor-pointer"><Plus className="w-4 h-4" />Book visit</Button>
                    </EmptyContent>
                  </Empty>
                ) : (
                  list.map((v) => (
                    <VisitCard key={v._id} visit={v} nowIso={nowIso} onEdit={() => setEditing(v)} onOutcome={() => setRecording(v)} />
                  ))
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {booking && <VisitDialog locationId={data?.locationId} defaultDay={booking.day} onClose={() => setBooking(null)} />}
      {editing && <VisitDialog visit={editing} onClose={() => setEditing(null)} />}
      {recording && <OutcomeDialog visit={recording} onClose={() => setRecording(null)} />}
    </div>
  );
}
