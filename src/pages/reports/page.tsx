import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Authenticated } from "convex/react";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import type { Id } from "@/convex/_generated/dataModel.js";
import {
  FileDown,
  FileText,
  Users,
  ArrowRightLeft,
  ClipboardCheck,
  ShieldAlert,
  Receipt,
  TrendingUp,
  Download,
} from "lucide-react";
import { cn } from "@/lib/utils.ts";
import {
  exportCensusPDF, exportCensusCSV,
  exportMoveInOutPDF, exportMoveInOutCSV,
  exportDocCompletionPDF, exportDocCompletionCSV,
  exportIncidentPDF, exportIncidentCSV,
  exportBillingPDF, exportBillingCSV,
  exportPipelinePDF, exportPipelineCSV,
} from "./_lib/export-utils.ts";
import { runPdf } from "@/lib/pdf.ts";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";

// ─── Date helpers ─────────────────────────────────────────────────────────────

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function firstOfMonthStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

// ─── Page ─────────────────────────────────────────────────────────────────────

function ReportsPageInner() {
  const [tab, setTab] = useState("census");
  const [startDate, setStartDate] = useState(firstOfMonthStr());
  const [endDate, setEndDate] = useState(todayStr());
  const { filterValue: locationFilter, setFilter: setLocationFilter } = useHomeCommunity();

  const currentUser = useQuery(api.users.getCurrentUser);
  const locations = useQuery(api.locations.list) ?? [];
  const isCorporate = currentUser?.role === "corporate";
  const locationId = isCorporate && locationFilter !== "all" ? (locationFilter as Id<"locations">) : undefined;

  // Queries
  const censusData = useQuery(api.reports.censusReport, { locationId });
  const moveData = useQuery(api.reports.moveInOutSummary, { startDate, endDate, locationId });
  const docData = useQuery(api.reports.documentCompletionReport, { locationId });
  const incidentData = useQuery(api.reports.incidentSummary, { startDate, endDate, locationId });
  const billingData = useQuery(api.reports.billingSummary, { startDate, endDate, locationId });
  const pipelineData = useQuery(api.reports.pipelineReport, { startDate, endDate, locationId });

  return (
    <div className="flex-1 overflow-auto p-6 space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Reports & Exports</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Generate and download reports for your facility</p>
        </div>
        {/* Date range picker */}
        <div className="flex items-end gap-3 flex-wrap">
          {isCorporate && (
            <div className="space-y-1">
              <Label className="text-xs">Location</Label>
              <Select value={locationFilter} onValueChange={setLocationFilter}>
                <SelectTrigger className="w-44 h-9"><SelectValue placeholder="All Locations" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Locations</SelectItem>
                  {locations.map((l) => (
                    <SelectItem key={l._id} value={l._id}>{l.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1">
            <Label className="text-xs">Start Date</Label>
            <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-40 h-9" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">End Date</Label>
            <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-40 h-9" />
          </div>
        </div>
      </div>

      {/* Quick summary bar */}
      {censusData && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <StatCard icon={Users} label="Current Residents" value={censusData.totalResidents} color="blue" />
          <StatCard icon={ArrowRightLeft} label="Move-Ins (period)" value={moveData?.moveInCount ?? "—"} color="green" />
          <StatCard icon={ShieldAlert} label="Incidents (period)" value={incidentData?.total ?? "—"} color="red" />
          <StatCard icon={Receipt} label="Invoices (period)" value={billingData?.invoiceCount ?? "—"} color="amber" />
        </div>
      )}

      {/* Report tabs */}
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex-wrap h-auto gap-1">
          <TabsTrigger value="census" className="gap-1.5"><Users className="w-3.5 h-3.5" />Census</TabsTrigger>
          <TabsTrigger value="moveinout" className="gap-1.5"><ArrowRightLeft className="w-3.5 h-3.5" />Move-In/Out</TabsTrigger>
          <TabsTrigger value="documents" className="gap-1.5"><ClipboardCheck className="w-3.5 h-3.5" />Documents</TabsTrigger>
          <TabsTrigger value="incidents" className="gap-1.5"><ShieldAlert className="w-3.5 h-3.5" />Incidents</TabsTrigger>
          <TabsTrigger value="billing" className="gap-1.5"><Receipt className="w-3.5 h-3.5" />Billing</TabsTrigger>
          <TabsTrigger value="pipeline" className="gap-1.5"><TrendingUp className="w-3.5 h-3.5" />Pipeline</TabsTrigger>
        </TabsList>

        {/* ─── Census ─────────────────────────────────────────────── */}
        <TabsContent value="census" className="mt-4 space-y-4">
          <ReportHeader
            title="Census Report"
            description="All current residents with their unit and care level."
            onPDF={() => censusData && runPdf(() => exportCensusPDF(censusData))}
            onCSV={() => censusData && exportCensusCSV(censusData)}
            ready={!!censusData}
          />
          {!censusData ? <TableSkeleton /> : (
            <ReportTable
              headers={["Resident Name", "Unit", "Care Level", "Move-In Date"]}
              rows={censusData.residents.map((r) => [r.name, r.unit, r.careLevel, r.moveInDate])}
            />
          )}
        </TabsContent>

        {/* ─── Move-In/Out ─────────────────────────────────────────── */}
        <TabsContent value="moveinout" className="mt-4 space-y-4">
          <ReportHeader
            title="Move-In / Move-Out Summary"
            description={`Move-ins and move-outs between ${startDate} and ${endDate}.`}
            onPDF={() => moveData && runPdf(() => exportMoveInOutPDF(moveData, startDate, endDate))}
            onCSV={() => moveData && exportMoveInOutCSV(moveData)}
            ready={!!moveData}
          />
          {!moveData ? <TableSkeleton /> : (
            <div className="space-y-4">
              <div className="flex gap-4 text-sm">
                <span className="text-green-700 font-medium">Move-Ins: {moveData.moveInCount}</span>
                <span className="text-red-700 font-medium">Move-Outs: {moveData.moveOutCount}</span>
                <span className="font-medium">Net: {moveData.netChange >= 0 ? "+" : ""}{moveData.netChange}</span>
              </div>
              {moveData.moveIns.length > 0 && (
                <div>
                  <p className="text-sm font-semibold mb-2">Move-Ins</p>
                  <ReportTable
                    headers={["Name", "Unit", "Care Level", "Move-In Date", "Source"]}
                    rows={moveData.moveIns.map((r) => [r.name, r.unit, r.careLevel ?? "—", r.moveInDate ?? "—", r.source ?? "—"])}
                  />
                </div>
              )}
              {moveData.moveOuts.length > 0 && (
                <div>
                  <p className="text-sm font-semibold mb-2">Move-Outs</p>
                  <ReportTable
                    headers={["Name", "Unit", "Move-Out Date"]}
                    rows={moveData.moveOuts.map((r) => [r.name, r.unit, r.moveOutDate ?? "—"])}
                  />
                </div>
              )}
              {moveData.moveIns.length === 0 && moveData.moveOuts.length === 0 && (
                <p className="text-sm text-muted-foreground py-4 text-center">No move-ins or move-outs in this date range.</p>
              )}
            </div>
          )}
        </TabsContent>

        {/* ─── Documents ─────────────────────────────────────────── */}
        <TabsContent value="documents" className="mt-4 space-y-4">
          <ReportHeader
            title="Document Completion Rate"
            description="Document status for all current residents."
            onPDF={() => docData && runPdf(() => exportDocCompletionPDF(docData))}
            onCSV={() => docData && exportDocCompletionCSV(docData)}
            ready={!!docData}
          />
          {!docData ? <TableSkeleton /> : (
            <>
              <p className="text-sm text-muted-foreground">
                Average completion: <span className="font-semibold text-foreground">{docData.avgCompletion}%</span>
              </p>
              <ReportTable
                headers={["Resident", "Unit", "Total Docs", "Completed", "Pending", "% Complete"]}
                rows={docData.rows.map((r) => [
                  r.name, r.unit, String(r.total), String(r.completed),
                  String(r.pending),
                  <span key="pct" className={cn("font-medium", r.completionPct === 100 ? "text-green-700" : r.completionPct < 50 ? "text-red-700" : "")}>
                    {r.completionPct}%
                  </span>,
                ])}
              />
            </>
          )}
        </TabsContent>

        {/* ─── Incidents ─────────────────────────────────────────── */}
        <TabsContent value="incidents" className="mt-4 space-y-4">
          <ReportHeader
            title="Incident Summary"
            description={`Incidents between ${startDate} and ${endDate}.`}
            onPDF={() => incidentData && runPdf(() => exportIncidentPDF(incidentData, startDate, endDate))}
            onCSV={() => incidentData && exportIncidentCSV(incidentData)}
            ready={!!incidentData}
          />
          {!incidentData ? <TableSkeleton /> : (
            <>
              <div className="flex gap-4 text-sm flex-wrap">
                <span>Total: <strong>{incidentData.total}</strong></span>
                <span className="text-red-700">Open: <strong>{incidentData.open}</strong></span>
                <span className="text-green-700">Closed: <strong>{incidentData.closed}</strong></span>
                {Object.entries(incidentData.byType).map(([t, c]) => (
                  <Badge key={t} variant="outline" className="text-xs">{t.replace("_", " ")}: {c}</Badge>
                ))}
              </div>
              <ReportTable
                headers={["Date", "Resident", "Type", "Severity", "Status", "Description"]}
                rows={incidentData.rows.map((r) => [
                  r.date, r.resident, r.type.replace("_", " "),
                  <SeverityBadge key="sev" severity={r.severity} />,
                  r.status.replace("_", " "), r.description,
                ])}
              />
            </>
          )}
        </TabsContent>

        {/* ─── Billing ─────────────────────────────────────────────── */}
        <TabsContent value="billing" className="mt-4 space-y-4">
          <ReportHeader
            title="Billing Summary"
            description={`Invoices with period start between ${startDate} and ${endDate}.`}
            onPDF={() => billingData && runPdf(() => exportBillingPDF(billingData, startDate, endDate))}
            onCSV={() => billingData && exportBillingCSV(billingData)}
            ready={!!billingData}
          />
          {!billingData ? <TableSkeleton /> : (
            <>
              <div className="flex gap-6 text-sm flex-wrap">
                <span>Billed: <strong>${billingData.totalBilled.toLocaleString()}</strong></span>
                <span className="text-green-700">Paid: <strong>${billingData.totalPaid.toLocaleString()}</strong></span>
                <span className="text-amber-700">Outstanding: <strong>${billingData.totalOutstanding.toLocaleString()}</strong></span>
              </div>
              <ReportTable
                headers={["Invoice #", "Resident", "Period Start", "Period End", "Total", "Status", "Due Date"]}
                rows={billingData.rows.map((r) => [
                  r.invoiceNumber, r.resident, r.periodStart, r.periodEnd,
                  `$${r.total.toLocaleString()}`,
                  <InvoiceStatusBadge key="st" status={r.status} />,
                  r.dueDate,
                ])}
              />
            </>
          )}
        </TabsContent>

        {/* ─── Pipeline ─────────────────────────────────────────────── */}
        <TabsContent value="pipeline" className="mt-4 space-y-4">
          <ReportHeader
            title="Pipeline Report"
            description={`Leads created between ${startDate} and ${endDate}.`}
            onPDF={() => pipelineData && runPdf(() => exportPipelinePDF(pipelineData, startDate, endDate))}
            onCSV={() => pipelineData && exportPipelineCSV(pipelineData)}
            ready={!!pipelineData}
          />
          {!pipelineData ? <TableSkeleton /> : (
            <>
              <div className="flex gap-6 text-sm">
                <span>Total Leads: <strong>{pipelineData.total}</strong></span>
                <span>Conversion Rate: <strong>{pipelineData.conversionRate}%</strong></span>
              </div>
              <ReportTable
                headers={["Name", "Stage", "Source", "Created", "Move-In Date"]}
                rows={pipelineData.rows.map((r) => [r.name, r.stage.replace("_", " "), r.source, r.created, r.moveInDate])}
              />
            </>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ─── Sub-components ────────────────────────────────────────────────────────

function StatCard({ icon: Icon, label, value, color }: { icon: React.ElementType; label: string; value: number | string; color: string }) {
  const colorMap: Record<string, string> = {
    blue: "bg-blue-100 dark:bg-blue-900/30 text-blue-700",
    green: "bg-green-100 dark:bg-green-900/30 text-green-800",
    red: "bg-red-100 dark:bg-red-900/30 text-red-700",
    amber: "bg-amber-100 dark:bg-amber-900/30 text-amber-700",
  };
  return (
    <Card>
      <CardContent className="pt-4 pb-4">
        <div className="flex items-center gap-3">
          <div className={cn("w-9 h-9 rounded-lg flex items-center justify-center shrink-0", colorMap[color])}>
            <Icon className="w-4 h-4" />
          </div>
          <div>
            <p className="text-xl font-bold">{value}</p>
            <p className="text-xs text-muted-foreground">{label}</p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function ReportHeader({ title, description, onPDF, onCSV, ready }: {
  title: string; description: string;
  onPDF: () => void; onCSV: () => void; ready: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4 flex-wrap">
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <div className="flex gap-2 shrink-0">
        <Button variant="secondary" size="sm" disabled={!ready} onClick={onCSV} className="gap-1.5">
          <Download className="w-3.5 h-3.5" /> CSV
        </Button>
        <Button variant="secondary" size="sm" disabled={!ready} onClick={onPDF} className="gap-1.5">
          <FileDown className="w-3.5 h-3.5" /> PDF
        </Button>
      </div>
    </div>
  );
}

function ReportTable({ headers, rows }: { headers: string[]; rows: (string | React.ReactNode)[][] }) {
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground py-6 text-center">No data for this period.</p>;
  }
  return (
    <div className="rounded-lg border overflow-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b bg-muted/40">
            {headers.map((h) => (
              <th key={h} className="px-3 py-2.5 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wide whitespace-nowrap">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b last:border-0 hover:bg-accent/30 transition-colors">
              {row.map((cell, j) => (
                <td key={j} className="px-3 py-2.5 text-sm whitespace-nowrap max-w-[200px] truncate">{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TableSkeleton() {
  return (
    <div className="space-y-2">
      <Skeleton className="h-9 w-full" />
      {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-12 w-full" />)}
    </div>
  );
}

function SeverityBadge({ severity }: { severity: string }) {
  const map: Record<string, string> = {
    low: "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300",
    moderate: "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/40 dark:text-yellow-300",
    high: "bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300",
    critical: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300",
  };
  return <Badge className={cn("text-xs capitalize", map[severity] ?? "")}>{severity}</Badge>;
}

function InvoiceStatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    paid: "bg-green-100 text-green-800",
    sent: "bg-blue-100 text-blue-700",
    overdue: "bg-red-100 text-red-700",
    draft: "bg-gray-100 text-gray-700",
    void: "bg-gray-100 text-gray-600 line-through",
  };
  return <Badge className={cn("text-xs capitalize", map[status] ?? "")}>{status}</Badge>;
}

export default function ReportsPage() {
  return (
    <Authenticated>
      <ReportsPageInner />
    </Authenticated>
  );
}
