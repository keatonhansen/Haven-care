import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "convex/react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameMonth, startOfMonth, startOfWeek } from "date-fns";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { AREAS, AREA_KEYS, OWNERS, type AreaKey, type ItemStatus, type OwnerKey } from "@/convex/surveyReadinessLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { StatusBadge } from "@/components/status-badge.tsx";
import { STATUS_TONES, type StatusTone } from "@/lib/status-tones.ts";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { localDay } from "@/lib/med-safety.ts";
import { cn } from "@/lib/utils.ts";

const TONE: Record<ItemStatus, StatusTone> = { overdue: "critical", due_soon: "warning", ok: "info" };
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MAX_PER_DAY = 3;

/** Month view of every Utah due date, filterable by area and owner. Each entry links to its record. */
export default function ComplianceCalendar() {
  const { filterId, homeId } = useHomeCommunity();
  const [today] = useState(() => localDay(new Date()));
  const data = useQuery(api.surveyReadiness.get, { locationId: (filterId ?? homeId) as Id<"locations"> | undefined, today });
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [area, setArea] = useState<AreaKey | "all">("all");
  const [owner, setOwner] = useState<OwnerKey | "all">("all");
  const [openDay, setOpenDay] = useState<string | null>(null);

  const byDay = useMemo(() => {
    const map = new Map<string, NonNullable<typeof data>["items"]>();
    for (const i of data?.items ?? []) {
      if (!i.dueDate || (area !== "all" && i.area !== area) || (owner !== "all" && i.owner !== owner)) continue;
      map.set(i.dueDate, [...(map.get(i.dueDate) ?? []), i]);
    }
    return map;
  }, [data, area, owner]);

  if (data === undefined) return <Skeleton className="h-[480px] w-full rounded-xl" />;
  if (data === null) return <p className="py-8 text-center text-sm text-muted-foreground">You don't have access to compliance due dates.</p>;

  const days = eachDayOfInterval({ start: startOfWeek(startOfMonth(month)), end: endOfWeek(endOfMonth(month)) });
  const undated = data.items.filter((i) => !i.dueDate && i.status !== "ok" && (area === "all" || i.area === area) && (owner === "all" || i.owner === owner));
  const dayItems = openDay ? byDay.get(openDay) ?? [] : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button size="icon" variant="ghost" onClick={() => setMonth((m) => addMonths(m, -1))} aria-label="Previous month" className="cursor-pointer"><ChevronLeft className="size-4" /></Button>
          <h2 className="w-40 text-center font-semibold">{format(month, "MMMM yyyy")}</h2>
          <Button size="icon" variant="ghost" onClick={() => setMonth((m) => addMonths(m, 1))} aria-label="Next month" className="cursor-pointer"><ChevronRight className="size-4" /></Button>
          <Button size="sm" variant="ghost" onClick={() => setMonth(startOfMonth(new Date()))} className="cursor-pointer">Today</Button>
        </div>
        <div className="flex-1" />
        <Select value={area} onValueChange={(v) => setArea(v as AreaKey | "all")}>
          <SelectTrigger className="w-52 cursor-pointer" aria-label="Area"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All areas</SelectItem>
            {AREA_KEYS.map((k) => <SelectItem key={k} value={k}>{AREAS[k].label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={owner} onValueChange={(v) => setOwner(v as OwnerKey | "all")}>
          <SelectTrigger className="w-44 cursor-pointer" aria-label="Owner"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All owners</SelectItem>
            {(Object.keys(OWNERS) as OwnerKey[]).map((k) => <SelectItem key={k} value={k}>{OWNERS[k]}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {undated.length > 0 && (
        <Card className="py-3">
          <CardContent className="px-3 space-y-2">
            <p className="text-xs font-medium text-muted-foreground">Not on file, no date to count from ({undated.length})</p>
            <div className="flex flex-wrap gap-1.5">
              {undated.slice(0, 12).map((i) => (
                <Link key={i.key} to={i.link} className="cursor-pointer"><StatusBadge tone="critical">{i.title}</StatusBadge></Link>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="overflow-x-auto rounded-xl border">
        <div className="grid min-w-[720px] grid-cols-7">
          {WEEKDAYS.map((d) => <div key={d} className="border-b bg-muted/40 px-2 py-1.5 text-xs font-medium text-muted-foreground">{d}</div>)}
          {days.map((d) => {
            const key = format(d, "yyyy-MM-dd");
            const items = byDay.get(key) ?? [];
            return (
              <button key={key} type="button" onClick={() => setOpenDay(openDay === key ? null : key)}
                className={cn("min-h-24 border-b border-r p-1.5 text-left align-top hover:bg-muted/40 cursor-pointer",
                  !isSameMonth(d, month) && "bg-muted/20 text-muted-foreground", openDay === key && "ring-2 ring-inset ring-primary")}>
                <span className={cn("inline-flex size-6 items-center justify-center rounded-full text-xs", key === today && "bg-primary text-primary-foreground font-semibold")}>
                  {format(d, "d")}
                </span>
                <div className="mt-1 space-y-0.5">
                  {items.slice(0, MAX_PER_DAY).map((i) => (
                    <p key={i.key} className={cn("truncate rounded px-1 text-[11px] border", STATUS_TONES[TONE[i.status]].soft)}>{i.title}</p>
                  ))}
                  {items.length > MAX_PER_DAY && <p className="px-1 text-[11px] text-muted-foreground">+{items.length - MAX_PER_DAY} more</p>}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {openDay && (
        <Card className="py-3">
          <CardContent className="px-3 space-y-2">
            <p className="text-sm font-semibold">{format(new Date(`${openDay}T12:00:00`), "EEEE, MMMM d")}</p>
            {dayItems.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing due this day.</p>
            ) : (
              <ul className="divide-y rounded-lg border">
                {dayItems.map((i) => (
                  <li key={i.key}>
                    <Link to={i.link} className="flex items-center gap-3 px-3 py-2 hover:bg-muted/50 cursor-pointer">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{i.title}</p>
                        <p className="truncate text-xs text-muted-foreground">{AREAS[i.area].label} · {OWNERS[i.owner]} · {i.detail}</p>
                      </div>
                      <StatusBadge tone={TONE[i.status]}>{i.status === "overdue" ? "Overdue" : i.status === "due_soon" ? "Due soon" : "Scheduled"}</StatusBadge>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
