import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, XAxis, YAxis } from "recharts";
import { BarChart3, ChevronRight, Printer } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { MAX_REPORT_DAYS, SHIFT_LABELS, durationLabel, summarize, type Bucket } from "@/convex/callLightLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group.tsx";
import { cn } from "@/lib/utils.ts";
import { TONE_TEXT, dayBefore, daysRange, waitTone } from "../_lib/call-light-lib.ts";

const RANGES = [{ days: 1, label: "Today" }, { days: 7, label: "7 days" }, { days: 30, label: "30 days" }] as const;
const chartConfig = { avgMinutes: { label: "Avg minutes", color: "var(--chart-1)" } } satisfies ChartConfig;

const hourLabel = (h: number) => (h === 0 ? "12a" : h === 12 ? "12p" : h < 12 ? `${h}a` : `${h - 12}p`);
const pct = (b: Bucket) => (b.count ? Math.round((b.withinGoal / b.count) * 100) : 0);

function Stat({ label, value, className }: { label: string; value: string | number; className?: string }) {
  return (
    <Card className="py-4">
      <CardContent className="px-4">
        <p className={cn("text-2xl font-bold tabular-nums", className)}>{value}</p>
        <p className="text-xs text-muted-foreground">{label}</p>
      </CardContent>
    </Card>
  );
}

function BucketLine({ label, b, goalMinutes, to }: { label: string; b: Bucket; goalMinutes: number; to?: string }) {
  const body = (
    <>
      <div className="min-w-0">
        <p className="text-sm font-medium truncate">{label}</p>
        <p className="text-xs text-muted-foreground">{b.count} call{b.count === 1 ? "" : "s"} · {pct(b)}% within goal</p>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <span className={cn("text-sm font-semibold tabular-nums font-mono", b.count ? TONE_TEXT[waitTone(b.avgSeconds, goalMinutes)] : "text-muted-foreground")}>
          {b.count ? durationLabel(b.avgSeconds) : "—"}
        </span>
        {to && <ChevronRight className="w-4 h-4 text-muted-foreground" />}
      </div>
    </>
  );
  return to ? (
    <Link to={to} className="flex items-center justify-between gap-2 rounded-lg px-2 py-2 hover:bg-accent/50 cursor-pointer">{body}</Link>
  ) : (
    <div className="flex items-center justify-between gap-2 px-2 py-2">{body}</div>
  );
}

/** Response time report for a date range, compared with the team's goal. */
export default function ResponseReport({ locationId, goalMinutes }: { locationId: Id<"locations">; goalMinutes: number }) {
  const [days, setDays] = useState<number>(7);
  // Captured once per range change so the query arguments stay stable between renders.
  const range = useMemo(() => daysRange(dayBefore(days - 1), dayBefore(0)), [days]);
  const data = useQuery(api.callLights.report, { locationId, ...range });
  const summary = useMemo(() => (data ? summarize(data.rows, goalMinutes, (iso) => new Date(iso).getHours()) : null), [data, goalMinutes]);

  return (
    <div className="space-y-4">
      <div className="no-print flex items-center justify-between gap-3 flex-wrap">
        <ToggleGroup type="single" value={String(days)} onValueChange={(v) => v && setDays(Number(v))} className="bg-muted rounded-lg p-1">
          {RANGES.map((r) => (
            <ToggleGroupItem key={r.days} value={String(r.days)} className="cursor-pointer px-3 text-xs data-[state=on]:bg-background">{r.label}</ToggleGroupItem>
          ))}
        </ToggleGroup>
        {summary && summary.count > 0 && (
          <Button size="sm" variant="secondary" onClick={() => window.print()} className="cursor-pointer"><Printer className="w-4 h-4" />Print report</Button>
        )}
      </div>

      {!summary ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
          <Skeleton className="h-64 w-full" />
        </div>
      ) : summary.count === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><BarChart3 /></EmptyMedia>
            <EmptyTitle>No answered calls yet</EmptyTitle>
            <EmptyDescription>Response times show here once calls are answered on the live board or entered from the printout.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <p className="hidden print:block text-sm">Call light response times, last {days === 1 ? "day" : `${days} days`} · goal {goalMinutes} minutes</p>
          {data?.truncated && <p className="text-xs text-amber-700 dark:text-amber-400">Showing the first {data.rows.length} calls. Pick a shorter range for the full picture (up to {MAX_REPORT_DAYS} days).</p>}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Stat label="Calls answered" value={summary.count} />
            <Stat label="Average response" value={durationLabel(summary.avgSeconds)} className={TONE_TEXT[waitTone(summary.avgSeconds, goalMinutes)]} />
            <Stat label={`Within ${goalMinutes} min goal`} value={`${summary.withinGoalPct}%`} className={summary.withinGoalPct >= 90 ? TONE_TEXT.ok : summary.withinGoalPct >= 75 ? TONE_TEXT.warn : TONE_TEXT.late} />
            <Stat label={`Longest wait · median ${durationLabel(summary.medianSeconds)}`} value={durationLabel(summary.longestSeconds)} className={TONE_TEXT[waitTone(summary.longestSeconds, goalMinutes)]} />
          </div>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Average response by hour</CardTitle>
              <CardDescription className="text-xs">Red bars are over twice the goal. The dashed line is the goal.</CardDescription>
            </CardHeader>
            <CardContent>
              <ChartContainer config={chartConfig} className="h-56 w-full">
                <BarChart data={summary.byHour.map((h) => ({ label: hourLabel(h.hour), avgMinutes: Math.round((h.avgSeconds / 60) * 10) / 10, calls: h.count, tone: waitTone(h.avgSeconds, goalMinutes) }))}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} interval={2} fontSize={11} />
                  <YAxis tickLine={false} axisLine={false} width={28} fontSize={11} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <ReferenceLine y={goalMinutes} stroke="var(--muted-foreground)" strokeDasharray="4 4" />
                  <Bar dataKey="avgMinutes" radius={4}>
                    {summary.byHour.map((h) => (
                      <Cell key={h.hour} fill={waitTone(h.avgSeconds, goalMinutes) === "late" ? "var(--destructive)" : "var(--color-avgMinutes)"} />
                    ))}
                  </Bar>
                </BarChart>
              </ChartContainer>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">By shift</CardTitle></CardHeader>
              <CardContent className="space-y-1">
                {summary.byShift.map((s) => <BucketLine key={s.shift} label={SHIFT_LABELS[s.shift]} b={s} goalMinutes={goalMinutes} />)}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">By resident</CardTitle>
                <CardDescription className="text-xs">Most calls first</CardDescription>
              </CardHeader>
              <CardContent className="space-y-1">
                {summary.byResident.slice(0, 10).map((r) => (
                  <BucketLine key={r.key} label={r.name} b={r} goalMinutes={goalMinutes} to={r.leadId ? `/leads/${r.leadId}` : undefined} />
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">By staff member</CardTitle>
                <CardDescription className="text-xs">Who answered</CardDescription>
              </CardHeader>
              <CardContent className="space-y-1">
                {summary.byStaff.slice(0, 10).map((s) => <BucketLine key={s.name} label={s.name} b={s} goalMinutes={goalMinutes} />)}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
