import { useState, type ReactNode } from "react";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { Info, TrendingDown, TrendingUp } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group.tsx";
import { cn } from "@/lib/utils.ts";
import { plural } from "@/lib/plural.ts";
import { todayLocal } from "@/pages/time-clock/_lib/format.ts";
import OccupancyForecast from "./occupancy-forecast.tsx";

const RANGES = [6, 12, 24] as const;
const occupancyConfig = { occupancyPct: { label: "Occupancy %", color: "var(--chart-3)" } } satisfies ChartConfig;
const flowConfig = {
  moveIns: { label: "Move-ins", color: "var(--chart-2)" },
  moveOuts: { label: "Move-outs", color: "var(--chart-1)" },
} satisfies ChartConfig;
const waitConfig = { waitlist: { label: "On waitlist", color: "var(--chart-4)" } } satisfies ChartConfig;
const daysConfig = {
  avgTurnoverDays: { label: "Turnover days", color: "var(--chart-1)" },
  avgPlacementDays: { label: "Days to placement", color: "var(--chart-2)" },
} satisfies ChartConfig;

const fmtDays = (d: number | null) => (d === null ? "—" : `${d} day${d === 1 ? "" : "s"}`);

function Stat({ label, value, hint, trend }: { label: string; value: string; hint?: string; trend?: number | null }) {
  return (
    <Card className="py-4 gap-1">
      <CardContent className="px-4 space-y-0.5">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="text-2xl font-bold tabular-nums">{value}</p>
        {trend != null && trend !== 0 ? (
          <p className={cn("text-xs flex items-center gap-1", trend > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400")}>
            {trend > 0 ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />}
            {trend > 0 ? "+" : ""}{trend} pts over the period
          </p>
        ) : hint ? (
          <p className="text-xs text-muted-foreground truncate">{hint}</p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function ChartCard({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <Card className="min-w-0">
      <CardHeader className="pb-0">
        <CardTitle className="text-base">{title}</CardTitle>
        <CardDescription className="text-xs">{description}</CardDescription>
      </CardHeader>
      <CardContent className="min-w-0">{children}</CardContent>
    </Card>
  );
}

const axis = { tickLine: false, axisLine: false, fontSize: 11 } as const;

/** Occupancy, move-ins/outs, waitlist length and turnover/placement time by month. */
export default function OccupancyTrends({ locationId }: { locationId: Id<"locations"> }) {
  const [months, setMonths] = useState<number>(12);
  const [today] = useState(todayLocal);
  const data = useQuery(api.occupancyTrends.trends, { locationId, today, months });

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Where occupancy is headed, how full the community has been, and how fast apartments turn and fill.</p>
      <OccupancyForecast locationId={locationId} />

      <div className="flex items-center justify-between gap-3 flex-wrap pt-2">
        <h2 className="text-sm font-semibold">History</h2>
        <ToggleGroup type="single" value={String(months)} onValueChange={(v) => v && setMonths(Number(v))} className="bg-muted rounded-lg p-1">
          {RANGES.map((r) => (
            <ToggleGroupItem key={r} value={String(r)} className="cursor-pointer px-3 text-xs data-[state=on]:bg-background">
              {r === 12 ? "1 yr" : r === 24 ? "2 yrs" : `${r} mo`}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      {data === undefined ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div>
          <div className="grid lg:grid-cols-2 gap-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-72" />)}</div>
        </div>
      ) : data === null ? (
        <p className="text-sm text-muted-foreground">Pick a community to see its trends.</p>
      ) : (
        <TrendsBody data={data} />
      )}
    </div>
  );
}

type Data = NonNullable<FunctionReturnType<typeof api.occupancyTrends.trends>>;

function TrendsBody({ data }: { data: Data }) {
  const s = data.summary;
  const points = data.points;
  const notes = [
    "Occupancy counts residents by their move-in and move-out dates against today's apartment count, so apartments marked occupied with no linked resident aren't included.",
    data.missingMoveIn > 0 && `${data.missingMoveIn} resident${data.missingMoveIn === 1 ? " has" : "s have"} no move-in date and ${data.missingMoveIn === 1 ? "isn't" : "aren't"} counted.`,
    "Turnover and placement times are tracked from today onward, so those charts fill in as apartments turn and people are placed.",
  ].filter((n): n is string => !!n);

  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Occupancy now" value={s.occupancyPct === null ? "—" : `${s.occupancyPct}%`} trend={s.occupancyChange} hint={plural(data.apartments, "apartment")} />
        <Stat label="Move-ins / move-outs" value={`${s.moveIns} / ${s.moveOuts}`} hint={`Net ${s.moveIns - s.moveOuts >= 0 ? "+" : ""}${s.moveIns - s.moveOuts}`} />
        <Stat label="Avg turnover" value={fmtDays(s.avgTurnoverDays)} hint={data.inTurnoverNow ? `${data.inTurnoverNow} turning now, longest ${data.longestTurnoverDays}d` : `${s.turnovers} finished`} />
        <Stat label="Avg time to placement" value={fmtDays(s.avgPlacementDays)} hint={`${s.waitlistNow} waiting · ${s.placements} placed`} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard title="Occupancy" description="Share of apartments with a resident at the end of each month">
          <ChartContainer config={occupancyConfig} className="h-56 w-full min-w-0">
            <AreaChart data={points} margin={{ left: 0, right: 8, top: 8 }}>
              <defs>
                <linearGradient id="occFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--color-occupancyPct)" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="var(--color-occupancyPct)" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="label" {...axis} minTickGap={16} />
              <YAxis {...axis} width={36} domain={[(min: number) => Math.max(0, Math.floor(min / 10) * 10 - 10), 100]} tickFormatter={(v: number) => `${v}%`} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Area dataKey="occupancyPct" type="monotone" stroke="var(--color-occupancyPct)" strokeWidth={2} fill="url(#occFill)" />
            </AreaChart>
          </ChartContainer>
        </ChartCard>

        <ChartCard title="Move-ins and move-outs" description="Residents arriving and leaving each month">
          <ChartContainer config={flowConfig} className="h-56 w-full">
            <BarChart data={points} margin={{ left: 0, right: 8, top: 8 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="label" {...axis} minTickGap={16} />
              <YAxis {...axis} width={28} allowDecimals={false} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <ChartLegend content={<ChartLegendContent />} />
              <Bar dataKey="moveIns" fill="var(--color-moveIns)" radius={3} />
              <Bar dataKey="moveOuts" fill="var(--color-moveOuts)" radius={3} />
            </BarChart>
          </ChartContainer>
        </ChartCard>

        <ChartCard title="Waitlist length" description="People waiting at the end of each month">
          <ChartContainer config={waitConfig} className="h-56 w-full">
            <LineChart data={points} margin={{ left: 0, right: 8, top: 8 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="label" {...axis} minTickGap={16} />
              <YAxis {...axis} width={28} allowDecimals={false} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Line dataKey="waitlist" type="stepAfter" stroke="var(--color-waitlist)" strokeWidth={2} dot={false} />
            </LineChart>
          </ChartContainer>
        </ChartCard>

        <ChartCard title="Turnover and placement time" description="Average days, for apartments readied and people placed that month">
          {s.turnovers === 0 && s.placements === 0 ? (
            <div className="h-56 flex flex-col items-center justify-center text-center gap-1 text-sm text-muted-foreground">
              <p className="font-medium text-foreground">Nothing timed yet</p>
              <p className="max-w-xs text-xs">This fills in as apartments finish turnover and people move off the waitlist.</p>
            </div>
          ) : (
          <ChartContainer config={daysConfig} className="h-56 w-full">
            <LineChart data={points} margin={{ left: 0, right: 8, top: 8 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="label" {...axis} minTickGap={16} />
              <YAxis {...axis} width={28} allowDecimals={false} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <ChartLegend content={<ChartLegendContent />} />
              <Line dataKey="avgTurnoverDays" stroke="var(--color-avgTurnoverDays)" strokeWidth={2} connectNulls dot={{ r: 3 }} />
              <Line dataKey="avgPlacementDays" stroke="var(--color-avgPlacementDays)" strokeWidth={2} connectNulls dot={{ r: 3 }} />
            </LineChart>
          </ChartContainer>
          )}
        </ChartCard>
      </div>

      <div className="flex gap-2 rounded-lg bg-muted/60 px-3 py-2.5 text-xs text-muted-foreground">
        <Info className="size-3.5 shrink-0 mt-0.5" />
        <ul className="space-y-0.5">{notes.map((n) => <li key={n}>{n}</li>)}</ul>
      </div>
    </>
  );
}
