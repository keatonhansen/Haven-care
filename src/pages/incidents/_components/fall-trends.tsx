import { useState } from "react";
import { useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Activity, ChevronRight, MapPin } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.js";
import { REPEAT_FALL_THRESHOLD } from "@/convex/incidentLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group.tsx";
import { cn } from "@/lib/utils.ts";

const RANGES = [30, 90, 180, 365] as const;
const chartConfig = { count: { label: "Falls", color: "var(--chart-3)" } } satisfies ChartConfig;

function formatHour(h: number) {
  if (h === 0) return "12a";
  if (h === 12) return "12p";
  return h < 12 ? `${h}a` : `${h - 12}p`;
}

function Stat({ label, value, tone }: { label: string; value: number | string; tone?: "danger" }) {
  return (
    <Card className="py-4">
      <CardContent className="px-4">
        <p className={cn("text-2xl font-bold tabular-nums", tone === "danger" && "text-red-700 dark:text-red-400")}>{value}</p>
        <p className="text-xs text-muted-foreground">{label}</p>
      </CardContent>
    </Card>
  );
}

function RankList({ items, empty }: { items: { label: string; count: number }[]; empty: string }) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  const max = items[0].count;
  return (
    <div className="space-y-2">
      {items.map((i) => (
        <div key={i.label} className="space-y-1">
          <div className="flex justify-between text-sm gap-2">
            <span className="truncate">{i.label}</span>
            <span className="tabular-nums text-muted-foreground shrink-0">{i.count}</span>
          </div>
          <div className="h-1.5 rounded-full bg-muted overflow-hidden">
            <div className="h-full rounded-full bg-primary" style={{ width: `${(i.count / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function FallTrends({ locationId }: { locationId?: Id<"locations"> }) {
  const [days, setDays] = useState<number>(90);
  const data = useQuery(api.incidentInvestigations.fallTrends, { days, locationId });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-sm text-muted-foreground">Patterns in reported falls to guide prevention.</p>
        <ToggleGroup type="single" value={String(days)} onValueChange={(v) => v && setDays(Number(v))} className="bg-muted rounded-lg p-1">
          {RANGES.map((r) => (
            <ToggleGroupItem key={r} value={String(r)} className="cursor-pointer px-3 text-xs data-[state=on]:bg-background">
              {r === 365 ? "1 yr" : `${r} days`}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      {data === undefined ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
          <Skeleton className="h-64 w-full" />
        </div>
      ) : data === null ? null : data.total === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><Activity /></EmptyMedia>
            <EmptyTitle>No falls in this period</EmptyTitle>
            <EmptyDescription>Fall reports from the last {data.days} days will show patterns here.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Stat label="Falls reported" value={data.total} />
            <Stat label="With injury" value={data.injuries} tone={data.injuries > 0 ? "danger" : undefined} />
            <Stat label={`Residents with ${REPEAT_FALL_THRESHOLD}+ falls`} value={data.topResidents.filter((r) => r.count >= REPEAT_FALL_THRESHOLD).length} />
            <Stat label="Busiest shift" value={[...data.byBlock].sort((a, b) => b.count - a.count)[0].label} />
          </div>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Time of day</CardTitle>
              <CardDescription className="text-xs">
                {data.byBlock.map((b) => `${b.label} ${b.count}`).join(" · ")}
                {data.unknownTime > 0 ? ` · ${data.unknownTime} with no time recorded` : ""}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ChartContainer config={chartConfig} className="h-56 w-full">
                <BarChart data={data.byHour.map((h) => ({ ...h, label: formatHour(h.hour) }))}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} interval={2} fontSize={11} />
                  <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={24} fontSize={11} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Bar dataKey="count" fill="var(--color-count)" radius={4} />
                </BarChart>
              </ChartContainer>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Residents</CardTitle>
                <CardDescription className="text-xs">Most falls first</CardDescription>
              </CardHeader>
              <CardContent className="space-y-1">
                {data.topResidents.length === 0 && <p className="text-sm text-muted-foreground">No resident-linked falls.</p>}
                {data.topResidents.map((r) => {
                  const row = (
                    <>
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{r.name}</p>
                        {r.injuries > 0 && <p className="text-xs text-red-700 dark:text-red-400">{r.injuries} with injury</p>}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {r.count >= REPEAT_FALL_THRESHOLD && (
                          <Badge className="text-xs bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400">Repeat</Badge>
                        )}
                        <span className="tabular-nums text-sm">{r.count}</span>
                        {r.leadId && <ChevronRight className="w-4 h-4 text-muted-foreground" />}
                      </div>
                    </>
                  );
                  return r.leadId ? (
                    <Link key={r.leadId} to={`/leads/${r.leadId}`} className="flex items-center justify-between gap-2 rounded-lg px-2 py-2 hover:bg-accent/50 cursor-pointer">
                      {row}
                    </Link>
                  ) : (
                    <div key={r.name} className="flex items-center justify-between gap-2 px-2 py-2">{row}</div>
                  );
                })}
              </CardContent>
            </Card>

            <div className="space-y-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base flex items-center gap-2"><MapPin className="w-4 h-4" />Where falls happen</CardTitle>
                </CardHeader>
                <CardContent>
                  <RankList items={data.topPlaces} empty="No locations recorded on fall reports." />
                </CardContent>
              </Card>
              {data.byLocation.length > 1 && (
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-base">By community</CardTitle></CardHeader>
                  <CardContent><RankList items={data.byLocation} empty="" /></CardContent>
                </Card>
              )}
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-base">Day of week</CardTitle></CardHeader>
                <CardContent>
                  <div className="grid grid-cols-7 gap-1 text-center">
                    {data.byWeekday.map((d) => {
                      const max = Math.max(...data.byWeekday.map((w) => w.count), 1);
                      return (
                        <div key={d.day} className="space-y-1">
                          <div className="h-16 flex items-end justify-center">
                            <div className="w-full max-w-6 rounded-t bg-primary/80" style={{ height: `${Math.max((d.count / max) * 100, d.count ? 8 : 2)}%` }} />
                          </div>
                          <p className="text-[11px] text-muted-foreground">{d.day}</p>
                          <p className="text-xs tabular-nums">{d.count}</p>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
