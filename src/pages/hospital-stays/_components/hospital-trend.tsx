import { useState } from "react";
import { useQuery } from "convex/react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Activity, BedDouble, Hospital, Repeat } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { READMIT_DAYS } from "@/convex/residentLeavesLogic.ts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { todayLocal, tzOffset } from "@/pages/time-clock/_lib/format.ts";

function Stat({ icon: Icon, label, value, sub }: { icon: typeof Hospital; label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border bg-card p-3">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Icon className="w-3.5 h-3.5" />{label}</p>
      <p className="text-lg font-semibold tabular-nums">{value}</p>
      {sub && <p className="text-[11px] text-muted-foreground">{sub}</p>}
    </div>
  );
}

/** Hospital transfers per month and the rate per 100 residents. Used here and on Analytics. */
export default function HospitalTrend({ locationId, title = "Hospitalizations, last 6 months" }: { locationId?: Id<"locations">; title?: string }) {
  const [today] = useState(todayLocal);
  const [tz] = useState(tzOffset);
  const data = useQuery(api.residentLeaves.trend, { locationId, today, tzOffsetMinutes: tz, months: 6 });

  if (data === undefined) return <Skeleton className="h-80 w-full" />;
  if (data === null) return null;

  const t = data.totals;
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex flex-wrap items-baseline gap-x-2">
          {title}
          {data.locationName && <span className="text-sm font-normal text-muted-foreground">{data.locationName}</span>}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
          <Stat icon={Hospital} label="Hospital transfers" value={String(t.transfers)} sub="Admissions and ER visits" />
          <Stat icon={Activity} label="Monthly rate" value={t.ratePer100 === null ? "–" : `${t.ratePer100}`} sub={`per 100 residents (census ${data.census})`} />
          <Stat icon={Repeat} label="Readmissions" value={String(t.readmissions)} sub={`Back within ${READMIT_DAYS} days`} />
          <Stat icon={BedDouble} label="Average stay" value={t.avgHospitalDays === null ? "–" : `${t.avgHospitalDays} days`} sub="Hospital admissions" />
        </div>
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={data.months} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
            <XAxis dataKey="label" tick={{ fontSize: 11 }} />
            <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
            <Tooltip contentStyle={{ fontSize: 12 }} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Bar dataKey="admissions" name="Admissions" stackId="h" fill="var(--color-chart-1)" />
            <Bar dataKey="erVisits" name="ER visits" stackId="h" fill="var(--color-chart-2)" />
            <Bar dataKey="leaves" name="Leaves / rehab" fill="var(--color-chart-4)" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </CardContent>
    </Card>
  );
}
