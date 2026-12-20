import { useRecordAccessLog } from "@/hooks/use-record-access-log.ts";
import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Authenticated, Unauthenticated } from "convex/react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Button } from "@/components/ui/button.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { toast } from "sonner";
import { DollarSign, AlertCircle, CheckCircle, Clock, FileText, Download, Receipt } from "lucide-react";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { formatCents } from "@/convex/chargeLogic.ts";
import PriceList from "./_components/price-list.tsx";
import UnbilledCharges from "./_components/unbilled-charges.tsx";
import RateCard from "./_components/rate-card.tsx";
import SuggestedCharges from "./_components/suggested-charges.tsx";
import OnlinePayments from "./_components/online-payments.tsx";
import AccountingExport from "./_components/accounting-export.tsx";

type InvoiceStatus = Doc<"invoices">["status"];

const STATUS_META: Record<InvoiceStatus, { label: string; color: string; icon: React.ElementType }> = {
  draft:   { label: "Draft",   color: "bg-gray-100 text-gray-600",   icon: FileText },
  sent:    { label: "Sent",    color: "bg-blue-100 text-blue-700",   icon: Clock },
  paid:    { label: "Paid",    color: "bg-green-100 text-green-800", icon: CheckCircle },
  overdue: { label: "Overdue", color: "bg-red-100 text-red-700",     icon: AlertCircle },
  void:    { label: "Void",    color: "bg-gray-100 text-gray-600",   icon: FileText },
};

const fmt = (n: number) => formatCents(Math.round(n * 100));

function BillingInner() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get("tab") ?? "invoices";
  const [statusFilter, setStatusFilter] = useState<InvoiceStatus | "all">("all");
  const [locationId, setLocationId] = useState<Id<"locations"> | undefined>();
  const locations = useQuery(api.locations.list, {});
  const me = useQuery(api.users.getCurrentUser, {});
  const canPickLocation = me?.role === "corporate" && (locations?.length ?? 0) > 1;

  const allInvoices = useQuery(api.billing.listAllInvoices, {});
  const filteredInvoices = useQuery(
    api.billing.listAllInvoices,
    statusFilter !== "all" ? { status: statusFilter } : "skip",
  );

  const invoices = statusFilter === "all" ? allInvoices : filteredInvoices;
  // Same subscription the To review tab uses, so the badge costs nothing extra
  const pending = useQuery(api.chargeSuggestions.listPending, { locationId });
  const pendingCount = pending ? pending.rows.length + (pending.hasMore ? 1 : 0) : 0;
  const logAccess = useRecordAccessLog();

  if (invoices === undefined || allInvoices === undefined) {
    return (
      <div className="p-6 space-y-4">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24" />)}
        </div>
        {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}
      </div>
    );
  }

  // Summary stats across all invoices
  const totalOutstanding = (allInvoices ?? [])
    .filter((i) => ["draft", "sent", "overdue"].includes(i.status))
    .reduce((s, i) => s + i.totalAmount, 0);
  const totalPaid = (allInvoices ?? [])
    .filter((i) => i.status === "paid")
    .reduce((s, i) => s + (i.paidAmount ?? i.totalAmount), 0);
  const overdueCount = (allInvoices ?? []).filter((i) => i.status === "overdue").length;
  const draftCount = (allInvoices ?? []).filter((i) => i.status === "draft").length;

  const handleCsvExport = () => {
    try {
      logAccess({ kind: "export", what: "Billing invoices (CSV)", residentCount: new Set(invoices.map((i) => i.residentName)).size });
      const headers = "Invoice #,Resident,Unit,Period,Total,Status,Due Date,Paid Date";
      const rows = invoices.map((inv) =>
        [
          inv.invoiceNumber,
          inv.residentName,
          inv.unitNumber ?? "",
          `${inv.periodStart} to ${inv.periodEnd}`,
          fmt(inv.totalAmount),
          STATUS_META[inv.status].label,
          inv.dueDate ?? "",
          inv.paidDate ?? "",
        ].join(","),
      );
      const csv = [headers, ...rows].join("\n");
      const blob = new Blob([csv], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `billing_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Exported");
    } catch {
      toast.error("Export failed");
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Receipt className="w-6 h-6 text-primary" /> Billing & Payments
          </h1>
          <p className="text-sm text-muted-foreground mt-1">Invoices, extra charges, the price list and monthly rates</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canPickLocation && locations && (
            <Select value={locationId ?? "mine"} onValueChange={(v) => setLocationId(v === "mine" ? undefined : (v as Id<"locations">))}>
              <SelectTrigger className="h-8 w-44 text-sm"><SelectValue placeholder="Community" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="mine">Default community</SelectItem>
                {locations.map((l) => <SelectItem key={l._id} value={l._id}>{l.name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          <Button size="sm" onClick={handleCsvExport} className="gap-2 cursor-pointer">
            <Download className="w-4 h-4" /> Export CSV
          </Button>
        </div>
      </div>

      <Tabs value={tab} onValueChange={(t) => setSearchParams({ tab: t }, { replace: true })}>
        <TabsList className="max-w-full justify-start overflow-x-auto overflow-y-hidden">
          <TabsTrigger value="invoices" className="cursor-pointer">Invoices</TabsTrigger>
          <TabsTrigger value="review" className="cursor-pointer">
            To review
            {pendingCount > 0 && <Badge className="ml-1.5 h-5 px-1.5 text-[10px]">{pendingCount > 200 ? "200+" : pendingCount}</Badge>}
          </TabsTrigger>
          <TabsTrigger value="extras" className="cursor-pointer">Extra charges</TabsTrigger>
          <TabsTrigger value="prices" className="cursor-pointer">Price list</TabsTrigger>
          <TabsTrigger value="rates" className="cursor-pointer">Rate card</TabsTrigger>
          <TabsTrigger value="online" className="cursor-pointer">Online payments</TabsTrigger>
          <TabsTrigger value="accounting" className="cursor-pointer">Accounting</TabsTrigger>
        </TabsList>
        <TabsContent value="accounting" className="mt-4"><AccountingExport locationId={locationId} /></TabsContent>
        <TabsContent value="online" className="mt-4"><OnlinePayments locationId={locationId} /></TabsContent>
        <TabsContent value="review" className="mt-4"><SuggestedCharges locationId={locationId} /></TabsContent>
        <TabsContent value="extras" className="mt-4"><UnbilledCharges locationId={locationId} /></TabsContent>
        <TabsContent value="prices" className="mt-4"><PriceList locationId={locationId} /></TabsContent>
        <TabsContent value="rates" className="mt-4"><RateCard locationId={locationId} /></TabsContent>
        <TabsContent value="invoices" className="mt-4 space-y-6">
      {/* Summary cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="pt-5 pb-4">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs text-muted-foreground">Total Paid</p>
                <p className="text-2xl font-bold text-green-700 mt-0.5">{fmt(totalPaid)}</p>
              </div>
              <CheckCircle className="w-5 h-5 text-green-700" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5 pb-4">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs text-muted-foreground">Outstanding</p>
                <p className={`text-2xl font-bold mt-0.5 ${totalOutstanding > 0 ? "text-orange-700" : "text-foreground"}`}>
                  {fmt(totalOutstanding)}
                </p>
              </div>
              <DollarSign className="w-5 h-5 text-orange-700" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5 pb-4">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs text-muted-foreground">Overdue</p>
                <p className={`text-2xl font-bold mt-0.5 ${overdueCount > 0 ? "text-red-700" : "text-foreground"}`}>
                  {overdueCount}
                </p>
              </div>
              <AlertCircle className="w-5 h-5 text-red-700" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5 pb-4">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs text-muted-foreground">Drafts</p>
                <p className="text-2xl font-bold mt-0.5">{draftCount}</p>
              </div>
              <FileText className="w-5 h-5 text-muted-foreground" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filter + Table */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <CardTitle className="text-base">All Invoices</CardTitle>
            <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as InvoiceStatus | "all")}>
              <SelectTrigger className="h-8 w-36 text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                {(["draft", "sent", "paid", "overdue", "void"] as const).map((s) => (
                  <SelectItem key={s} value={s}>{STATUS_META[s].label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent className="pb-4">
          {invoices.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8">No invoices found.</p>
          ) : (
            <div className="space-y-2">
              {invoices.map((inv) => {
                const meta = STATUS_META[inv.status];
                const StatusIcon = meta.icon;
                return (
                  <button
                    key={inv._id}
                    onClick={() => navigate(`/leads/${inv.leadId}`)}
                    className="w-full flex items-center gap-3 border rounded-lg px-3 py-2.5 hover:bg-accent/40 transition-colors cursor-pointer text-left"
                  >
                    <StatusIcon className="w-4 h-4 text-muted-foreground shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium">{inv.invoiceNumber}</span>
                        <span className="text-xs text-muted-foreground">·</span>
                        <span className="text-sm">{inv.residentName}</span>
                        {inv.unitNumber && (
                          <span className="text-xs text-muted-foreground">Unit {inv.unitNumber}</span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {inv.periodStart} → {inv.periodEnd}
                        {inv.dueDate ? ` · Due ${inv.dueDate}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${meta.color}`}>
                        {meta.label}
                      </span>
                      <span className="text-sm font-semibold">{fmt(inv.totalAmount)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function BillingPage() {
  return (
    <>
      <Authenticated><BillingInner /></Authenticated>
      <Unauthenticated><div className="p-12 text-center"><SignInButton /></div></Unauthenticated>
    </>
  );
}
