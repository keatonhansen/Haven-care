import { useState } from "react";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { format, parseISO } from "date-fns";
import { Area, AreaChart, CartesianGrid, Line, XAxis, YAxis } from "recharts";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, CalendarClock } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { cn } from "@/lib/utils.ts";
import { plural } from "@/lib/plural.ts";
import { todayLocal } from "@/pages/time-clock/_lib/format.ts";

type Data = NonNullable<FunctionReturnType<typeof api.occupancyForecast.forecast>>;
type ForecastEvent = Data["events"][number];

const config = {
  expectedPct: { label: "Expected", color: "var(--chart-3)" },
  possiblePct: { label: "If all approved move in", color: "var(--chart-2)" },
} satisfies ChartConfig;

const SOURCE_LABELS: Record<ForecastEvent["source"], string> = {
  planned_move_in: "Planned move-in",
  approved_no_date: "Approved, no move-in date",
  move_out_notice: "Move-out notice",
  discharge_notice: "Discharge notice",
};
const LIST_LIMIT = 8;
const axis = { tickLine: false, axisLine: false, fontSize: 11 } as const;
const fmtPct = (n: number | null) => (n === null ? "—" : `${n}%`);
const fmtDay = (d: string) => format(parseISO(d), "MMM d");

function Projection({ label, pct, residents, change }: { label: string; pct: number | null; residents?: number; change?: number | null }) {
  return (
    <div className="rounded-lg border bg-background/60 px-3 py-2.5 min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-xl font-bold tabular-nums">{fmtPct(pct)}</p>
      <p className={cn("text-xs truncate", change == null || change === 0 ? "text-muted-foreground" : change > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400")}>
        {residents !== undefined ? plural(residents, "resident") : ""}
        {change != null && change !== 0 ? ` · ${change > 0 ? "+" : ""}${Math.round(change * 10) / 10} pts` : ""}
      </p>
    </div>
  );
}

function EventRow({ e }: { e: ForecastEvent }) {
  const isIn = e.kind === "move_in";
  return (
    <li className="flex items-center gap-3 py-2">
      <span className={cn("size-7 shrink-0 rounded-full flex items-center justify-center", isIn ? "bg-emerald-500/10 text-emerald-800 dark:text-emerald-400" : "bg-red-500/10 text-red-700 dark:text-red-400")}>
        {isIn ? <ArrowUpRight className="size-4" /> : <ArrowDownRight className="size-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium truncate">{e.name}{e.apartment ? <span className="text-muted-foreground font-normal"> · Apt {e.apartment}</span> : null}</p>
        <p className="text-xs text-muted-foreground truncate">
          {SOURCE_LABELS[e.source]}
          {e.overdue && e.originalDate ? ` · was due ${fmtDay(e.originalDate)}` : ""}
        </p>
      </div>
      <div className="text-right shrink-0">
        <p className="text-sm tabular-nums">{e.source === "approved_no_date" ? "No date" : fmtDay(e.date)}</p>
        {e.overdue ? <Badge variant="destructive" className="text-[10px] px-1.5 py-0">Past due</Badge>
          : e.certainty === "possible" ? <Badge variant="secondary" className="text-[10px] px-1.5 py-0">Possible</Badge> : null}
      </div>
    </li>
  );
}

/** Next-90-days occupancy outlook shown above the history charts. */
export default function OccupancyForecast({ locationId }: { locationId: Id<"locations"> }) {
  const [today] = useState(todayLocal);
  const data = useQuery(api.occupancyForecast.forecast, { locationId, today });

  if (data === undefined) return <Skeleton className="h-96 w-full" />;
  if (data === null) return null;
  return <ForecastBody data={data} />;
}

function ForecastBody({ data }: { data: Data }) {
  const [showAll, setShowAll] = useState(false);
  const s = data.summary;
  const now = s.nowPct;
  const diff = (p: number | null) => (p === null || now === null ? null : p - now);
  const list = showAll ? data.events : data.events.slice(0, LIST_LIMIT);

  if (data.apartments === 0) {
    return (
      <Card>
        <CardHeader><CardTitle className="text-base flex items-center gap-2"><CalendarClock className="size-4 text-primary" />Next 90 days</CardTitle></CardHeader>
        <CardContent className="text-sm text-muted-foreground">Add apartments on the Apartments tab to see an occupancy forecast.</CardContent>
      </Card>
    );
  }

  return (
    <Card className="min-w-0">
      <CardHeader className="pb-0">
        <CardTitle className="text-base flex items-center gap-2"><CalendarClock className="size-4 text-primary" />Next 90 days</CardTitle>
        <CardDescription className="text-xs">
          Projected from move-out and discharge notices, planned move-ins and approved prospects. {s.expectedMoveIns} move-in{s.expectedMoveIns === 1 ? "" : "s"} and {s.expectedMoveOuts} move-out{s.expectedMoveOuts === 1 ? "" : "s"} on the calendar{s.possibleMoveIns ? `, plus ${s.possibleMoveIns} possible` : ""}.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 min-w-0">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <Projection label="In 30 days" pct={s.in30.expectedPct} residents={s.in30.expected} change={diff(s.in30.expectedPct)} />
          <Projection label="In 60 days" pct={s.in60.expectedPct} residents={s.in60.expected} change={diff(s.in60.expectedPct)} />
          <Projection label="In 90 days" pct={s.in90.expectedPct} residents={s.in90.expected} change={diff(s.in90.expectedPct)} />
          <Projection
            label={s.lowest.daysAway === 0 ? "Lowest point: today" : `Lowest point: ${fmtDay(s.lowest.date)}`}
            pct={s.lowest.expectedPct}
            residents={s.lowest.expected}
            change={diff(s.lowest.expectedPct)}
          />
        </div>

        {(s.overdue > 0 || s.overCapacity) && (
          <div className="flex gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
            <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              {s.overdue > 0 && <p>{s.overdue} move-in{s.overdue === 1 ? "" : "s"} or move-out{s.overdue === 1 ? " is" : "s are"} past due. Update the dates so the forecast stays accurate.</p>}
              {s.overCapacity && <p>If every approved prospect moves in, there would be more residents than apartments. Check for double-booked apartments.</p>}
            </div>
          </div>
        )}

        <div className="grid lg:grid-cols-[minmax(0,1fr)_320px] gap-4 min-w-0">
          <ChartContainer config={config} className="h-60 w-full min-w-0">
            <AreaChart data={data.points} margin={{ left: 0, right: 8, top: 8 }}>
              <defs>
                <linearGradient id="fcFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--color-expectedPct)" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="var(--color-expectedPct)" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="label" {...axis} minTickGap={20} />
              <YAxis {...axis} width={36} domain={[(min: number) => Math.max(0, Math.floor(min / 10) * 10 - 10), 100]} tickFormatter={(v: number) => `${v}%`} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <ChartLegend content={<ChartLegendContent />} />
              <Area dataKey="expectedPct" type="stepAfter" stroke="var(--color-expectedPct)" strokeWidth={2} fill="url(#fcFill)" />
              <Line dataKey="possiblePct" type="stepAfter" stroke="var(--color-possiblePct)" strokeWidth={2} strokeDasharray="5 4" dot={false} />
            </AreaChart>
          </ChartContainer>

          <div className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground mb-1">Coming up</p>
            {data.events.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center">No notices or planned move-ins in the next 90 days.</p>
            ) : (
              <>
                <ul className="divide-y">{list.map((e) => <EventRow key={`${e.leadId}-${e.kind}`} e={e} />)}</ul>
                {data.events.length > LIST_LIMIT && (
                  <Button variant="ghost" size="sm" className="w-full mt-1" onClick={() => setShowAll((v) => !v)}>
                    {showAll ? "Show less" : `Show all ${data.totalEvents}`}
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
