import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Authenticated, Unauthenticated } from "convex/react";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { toast } from "sonner";
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, LineChart, Line, CartesianGrid, Legend,
} from "recharts";
import { Users, TrendingUp, UserCheck, Percent, CalendarDays, Download, BarChart2, XCircle } from "lucide-react";
import HospitalTrend from "@/pages/hospital-stays/_components/hospital-trend.tsx";

const STAGE_LABELS: Record<string, string> = {
  inquiry: "Inquiry",
  tour: "Tour",
  application: "Application",
  approved: "Approved",
  moved_in: "Moved In",
  moved_out: "Moved Out",
};

const STAGE_COLORS: Record<string, string> = {
  inquiry: "#60a5fa",
  tour: "#a78bfa",
  application: "#fb923c",
  approved: "#34d399",
  moved_in: "#2dd4bf",
  moved_out: "#9ca3af",
};

const SOURCE_COLORS = ["#6366f1", "#f59e0b", "#10b981", "#ef4444", "#8b5cf6", "#06b6d4", "#f97316"];

const SOURCE_LABELS: Record<string, string> = {
  website: "Website",
  referral: "Referral",
  walk_in: "Walk-In",
  phone: "Phone",
  social_media: "Social Media",
  hospital: "Hospital",
  other: "Other",
  unknown: "Unknown",
};

const LOST_REASON_LABELS: Record<string, string> = {
  chose_competitor: "Chose a Competitor",
  cost: "Cost",
  passed_away: "Passed Away",
  chose_home_care: "Chose Home Care",
  not_ready: "Not Ready Yet",
  unresponsive: "Unresponsive",
  other: "Other",
};

function StatCard({
  title,
  value,
  sub,
  icon: Icon,
  accent,
}: {
  title: string;
  value: string | number;
  sub?: string;
  icon: React.ElementType;
  accent?: string;
}) {
  return (
    <Card>
      <CardContent className="pt-6">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-sm text-muted-foreground font-medium">{title}</p>
            <p className="text-3xl font-bold mt-1">{value}</p>
            {sub && <p className="text-xs text-muted-foreground mt-1">{sub}</p>}
          </div>
          <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${accent ?? "bg-primary/10"}`}>
            <Icon className="w-5 h-5 text-primary" />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function AnalyticsInner() {
  const data = useQuery(api.analytics.getAnalytics, {});

  const handleCsvExport = () => {
    if (!data) return;
    try {
      const lines: string[] = [];

      lines.push("## Summary");
      lines.push("Metric,Value");
      lines.push(`Active Leads,${data.totalLeads}`);
      lines.push(`Current Residents,${data.totalResidents}`);
      lines.push(`Capacity,${data.totalCapacity}`);
      lines.push(`Occupancy Rate,${data.occupancyRate}%`);
      lines.push(`Conversion Rate,${data.conversionRate}%`);
      lines.push(`Avg Days to Move-In,${data.avgDaysToMoveIn ?? "N/A"}`);
      lines.push("");

      lines.push("## Pipeline by Stage");
      lines.push("Stage,Count");
      data.stageCounts.forEach((s) => lines.push(`${STAGE_LABELS[s.stage] ?? s.stage},${s.count}`));
      lines.push("");

      lines.push("## Lead Sources");
      lines.push("Source,Count");
      data.sourceCounts.forEach((s) => lines.push(`${SOURCE_LABELS[s.source] ?? s.source},${s.count}`));
      lines.push("");

      lines.push("## Monthly Activity (Last 12 Months)");
      lines.push("Month,New Leads,Move-Ins,Move-Outs");
      data.monthlyCounts.forEach((m) =>
        lines.push(`${m.month},${m.newLeads},${m.moveIns},${m.moveOuts}`),
      );
      lines.push("");

      lines.push("## Lost Leads");
      lines.push(`Total Lost,${data.lostCount}`);
      lines.push("Reason,Count");
      data.lostReasonCounts.forEach((r) => lines.push(`${LOST_REASON_LABELS[r.reason] ?? r.reason},${r.count}`));

      const csv = lines.join("\n");
      const blob = new Blob([csv], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `abbington_report_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Report exported");
    } catch {
      toast.error("Export failed");
    }
  };

  if (data === undefined) {
    return (
      <div className="p-6 space-y-6">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28" />)}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
        </div>
        <Skeleton className="h-72" />
      </div>
    );
  }

  // Occupancy gauge color
  const occupancyColor =
    data.occupancyRate >= 90 ? "text-green-700" :
    data.occupancyRate >= 70 ? "text-yellow-700" : "text-red-700";

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <BarChart2 className="w-6 h-6 text-primary" />
            Reporting & Analytics
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Community performance overview — last updated now
          </p>
        </div>
        <Button size="sm" onClick={handleCsvExport} className="gap-2">
          <Download className="w-4 h-4" /> Export CSV
        </Button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="Active Leads" value={data.totalLeads} icon={TrendingUp} sub="In pipeline" />
        <StatCard title="Current Residents" value={data.totalResidents} icon={UserCheck} sub={`of ${data.totalCapacity} capacity`} />
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-sm text-muted-foreground font-medium">Occupancy Rate</p>
                <p className={`text-3xl font-bold mt-1 ${occupancyColor}`}>{data.occupancyRate}%</p>
                <p className="text-xs text-muted-foreground mt-1">{data.totalResidents} / {data.totalCapacity} units</p>
              </div>
              <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
                <Percent className="w-5 h-5 text-primary" />
              </div>
            </div>
            {/* Mini bar */}
            <div className="mt-3 w-full bg-muted rounded-full h-1.5 overflow-hidden">
              <div
                className={`h-1.5 rounded-full transition-all ${data.occupancyRate >= 90 ? "bg-green-500" : data.occupancyRate >= 70 ? "bg-yellow-500" : "bg-red-500"}`}
                style={{ width: `${data.occupancyRate}%` }}
              />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6 space-y-3">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-sm text-muted-foreground font-medium">Conversion Rate</p>
                <p className="text-3xl font-bold mt-1">{data.conversionRate}%</p>
                <p className="text-xs text-muted-foreground mt-1">Lead → Move-In</p>
              </div>
              <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
                <Users className="w-5 h-5 text-primary" />
              </div>
            </div>
            {data.avgDaysToMoveIn !== null && (
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground border-t pt-2">
                <CalendarDays className="w-3.5 h-3.5" />
                Avg {data.avgDaysToMoveIn} days to move-in
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Charts row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Pipeline bar chart */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Pipeline by Stage</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={data.stageCounts} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis
                  dataKey="stage"
                  tick={{ fontSize: 11 }}
                  tickFormatter={(v) => STAGE_LABELS[v] ?? v}
                />
                <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                <Tooltip
                  formatter={(v) => [v, "Count"]}
                  labelFormatter={(l) => STAGE_LABELS[l] ?? l}
                  contentStyle={{ fontSize: 12 }}
                />
                <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                  {data.stageCounts.map((entry) => (
                    <Cell key={entry.stage} fill={STAGE_COLORS[entry.stage] ?? "#6366f1"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Lead source pie */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Lead Sources</CardTitle>
          </CardHeader>
          <CardContent>
            {data.sourceCounts.length === 0 ? (
              <div className="h-[240px] flex items-center justify-center text-sm text-muted-foreground">
                No source data yet
              </div>
            ) : (
              <div className="flex items-center gap-4">
                <ResponsiveContainer width="55%" height={220}>
                  <PieChart>
                    <Pie
                      data={data.sourceCounts}
                      dataKey="count"
                      nameKey="source"
                      cx="50%"
                      cy="50%"
                      innerRadius={55}
                      outerRadius={90}
                      paddingAngle={3}
                    >
                      {data.sourceCounts.map((entry, i) => (
                        <Cell key={entry.source} fill={SOURCE_COLORS[i % SOURCE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(v, _, props) => [v, SOURCE_LABELS[props.payload.source] ?? props.payload.source]}
                      contentStyle={{ fontSize: 12 }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="flex-1 space-y-1.5">
                  {data.sourceCounts.map((entry, i) => (
                    <div key={entry.source} className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5">
                        <div
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ background: SOURCE_COLORS[i % SOURCE_COLORS.length] }}
                        />
                        <span className="text-muted-foreground">{SOURCE_LABELS[entry.source] ?? entry.source}</span>
                      </div>
                      <Badge variant="secondary" className="text-xs py-0 h-4">{entry.count}</Badge>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Monthly trends line chart */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Monthly Activity — Last 12 Months</CardTitle>
        </CardHeader>
        <CardContent>
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={data.monthlyCounts} margin={{ top: 4, right: 16, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
              <XAxis dataKey="month" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
              <Tooltip contentStyle={{ fontSize: 12 }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line type="monotone" dataKey="newLeads" name="New Leads" stroke="#6366f1" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="moveIns" name="Move-Ins" stroke="#2dd4bf" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="moveOuts" name="Move-Outs" stroke="#9ca3af" strokeWidth={2} dot={false} strokeDasharray="4 4" />
            </LineChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

      {/* Conversion funnel */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Conversion Funnel</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {data.stageCounts.filter((s) => s.stage !== "moved_out").map((s, i, arr) => {
              const max = arr[0]?.count || 1;
              const pct = max > 0 ? Math.round((s.count / max) * 100) : 0;
              return (
                <div key={s.stage} className="flex items-center gap-3">
                  <span className="text-xs text-muted-foreground w-24 shrink-0">{STAGE_LABELS[s.stage]}</span>
                  <div className="flex-1 bg-muted rounded-full h-5 overflow-hidden">
                    <div
                      className="h-5 rounded-full flex items-center px-2 transition-all"
                      style={{ width: `${Math.max(pct, 4)}%`, background: STAGE_COLORS[s.stage] }}
                    >
                      {pct > 15 && (
                        <span className="text-[10px] font-medium text-white">{s.count}</span>
                      )}
                    </div>
                  </div>
                  <span className="text-xs font-medium w-8 text-right">{s.count}</span>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Hospitalization rates (from Hospital Stays & Leaves) */}
      <HospitalTrend />

      {/* Lost lead reasons */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <XCircle className="w-4 h-4 text-muted-foreground" />
            Lost Lead Reasons
          </CardTitle>
        </CardHeader>
        <CardContent>
          {data.lostReasonCounts.length === 0 ? (
            <div className="py-6 text-center text-sm text-muted-foreground">
              No lost leads recorded yet
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground mb-1">{data.lostCount} lead{data.lostCount !== 1 ? "s" : ""} marked lost total</p>
              {data.lostReasonCounts.map((r) => {
                const max = data.lostReasonCounts[0]?.count || 1;
                const pct = max > 0 ? Math.round((r.count / max) * 100) : 0;
                return (
                  <div key={r.reason} className="flex items-center gap-3">
                    <span className="text-xs text-muted-foreground w-36 shrink-0">{LOST_REASON_LABELS[r.reason] ?? r.reason}</span>
                    <div className="flex-1 bg-muted rounded-full h-5 overflow-hidden">
                      <div className="h-5 rounded-full bg-red-400 dark:bg-red-500/70 flex items-center px-2 transition-all" style={{ width: `${Math.max(pct, 4)}%` }}>
                        {pct > 15 && <span className="text-[10px] font-medium text-white">{r.count}</span>}
                      </div>
                    </div>
                    <span className="text-xs font-medium w-8 text-right">{r.count}</span>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function AnalyticsPage() {
  return (
    <>
      <Authenticated>
        <AnalyticsInner />
      </Authenticated>
      <Unauthenticated>
        <div className="p-12 text-center"><SignInButton /></div>
      </Unauthenticated>
    </>
  );
}
