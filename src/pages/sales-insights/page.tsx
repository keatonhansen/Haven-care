import { useState } from "react";
import { Authenticated, useQuery } from "convex/react";
import { Flame, TrendingUp } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { localDay } from "@/lib/med-safety.ts";
import { formatMoney } from "@/lib/sales-intel.ts";
import SourcePerformance from "./_components/source-performance.tsx";
import { HotLeads, TeamPerformance } from "./_components/team-and-leads.tsx";
import SpendManager from "./_components/spend-manager.tsx";
import { usePermissions } from "@/hooks/use-permissions.ts";

const PERIODS = [
  { value: "1", label: "Last 30 days" },
  { value: "3", label: "Last 3 months" },
  { value: "6", label: "Last 6 months" },
  { value: "12", label: "Last 12 months" },
  { value: "0", label: "All time" },
];

function Stat({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <Card className="py-4">
      <CardContent className="px-4">
        <p className="text-xs text-muted-foreground font-medium">{label}</p>
        <p className="text-2xl font-bold mt-1 tabular-nums">{value}</p>
        {sub && <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>}
      </CardContent>
    </Card>
  );
}

function SalesInsightsInner() {
  const currentUser = useQuery(api.users.getCurrentUser);
  const locations = useQuery(api.locations.list);
  const [period, setPeriod] = useState("12");
  const [locationFilter, setLocationFilter] = useState("all");
  const [today] = useState(() => localDay(new Date()));
  const isCorporate = currentUser?.role === "corporate";
  const perms = usePermissions();
  const canView = perms.can("sales_insights", "view");
  const locationId = isCorporate && locationFilter !== "all" ? (locationFilter as Id<"locations">) : undefined;
  const data = useQuery(api.salesIntel.getSalesIntel, canView ? { months: Number(period), today, locationId } : "skip");

  if (currentUser === undefined || !perms.loaded) {
    return <div className="p-6 max-w-6xl mx-auto space-y-4"><Skeleton className="h-12 w-72" /><Skeleton className="h-64 w-full" /></div>;
  }
  if (!canView) {
    return <div className="p-6 max-w-6xl mx-auto"><p className="text-muted-foreground">Sales Insights is available to sales, marketing and administrators.</p></div>;
  }

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><TrendingUp className="w-6 h-6 text-primary" /> Sales Insights</h1>
          <p className="text-sm text-muted-foreground mt-1">Which referral sources and salespeople turn leads into move-ins, and what each lead costs.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Select value={period} onValueChange={setPeriod}>
            <SelectTrigger className="w-40 cursor-pointer"><SelectValue /></SelectTrigger>
            <SelectContent>{PERIODS.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}</SelectContent>
          </Select>
          {isCorporate && locations && locations.length > 1 && (
            <Select value={locationFilter} onValueChange={setLocationFilter}>
              <SelectTrigger className="w-44 cursor-pointer"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All locations</SelectItem>
                {locations.map((l) => <SelectItem key={l._id} value={l._id}>{l.name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
        </div>
      </div>

      {data === undefined ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div>
          <Skeleton className="h-72 w-full" />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <Stat label="New leads" value={data.totals.leads} />
            <Stat label="Move-ins" value={data.totals.moveIns} sub={`${data.totals.conversionRate}% conversion`} />
            <Stat label="Marketing spend" value={data.totals.spend > 0 ? formatMoney(data.totals.spend) : "-"} />
            <Stat label="Cost per lead" value={formatMoney(data.totals.costPerLead)} sub={`${formatMoney(data.totals.costPerMoveIn)} per move-in`} />
            <Card className="py-4 col-span-2 lg:col-span-1">
              <CardContent className="px-4">
                <p className="text-xs text-muted-foreground font-medium flex items-center gap-1"><Flame className="w-3 h-3 text-rose-700" /> Active lead mix</p>
                <div className="flex items-baseline gap-3 mt-1 tabular-nums">
                  <span><span className="text-2xl font-bold text-rose-700 dark:text-rose-400">{data.totals.hot}</span> <span className="text-xs text-muted-foreground">hot</span></span>
                  <span><span className="text-lg font-semibold text-amber-700 dark:text-amber-400">{data.totals.warm}</span> <span className="text-xs text-muted-foreground">warm</span></span>
                  <span><span className="text-lg font-semibold text-sky-700 dark:text-sky-400">{data.totals.cold}</span> <span className="text-xs text-muted-foreground">cold</span></span>
                </div>
              </CardContent>
            </Card>
          </div>

          {data.truncated && (
            <p className="text-xs text-amber-700 dark:text-amber-400">Showing the first 400 leads. Pick a single location for complete numbers.</p>
          )}

          <Tabs defaultValue="sources">
            <TabsList>
              <TabsTrigger value="sources" className="cursor-pointer">Sources</TabsTrigger>
              <TabsTrigger value="team" className="cursor-pointer">Team</TabsTrigger>
              <TabsTrigger value="leads" className="cursor-pointer">Top Leads</TabsTrigger>
              <TabsTrigger value="spend" className="cursor-pointer">Spend</TabsTrigger>
            </TabsList>
            <TabsContent value="sources" className="pt-4"><SourcePerformance data={data} /></TabsContent>
            <TabsContent value="team" className="pt-4"><TeamPerformance data={data} /></TabsContent>
            <TabsContent value="leads" className="pt-4"><HotLeads data={data} /></TabsContent>
            <TabsContent value="spend" className="pt-4"><SpendManager locationId={locationId} isCorporate={isCorporate} /></TabsContent>
          </Tabs>
        </>
      )}
    </div>
  );
}

export default function SalesInsightsPage() {
  return (
    <Authenticated>
      <SalesInsightsInner />
    </Authenticated>
  );
}
