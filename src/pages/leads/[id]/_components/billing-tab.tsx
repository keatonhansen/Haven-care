import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id, Doc } from "@/convex/_generated/dataModel.d.ts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog.tsx";
import { toast } from "sonner";
import { DollarSign, Plus, CheckCircle, Clock, AlertCircle, FileText, Pencil, Trash2 } from "lucide-react";
import { format } from "date-fns";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { formatCents as fmtCents } from "@/convex/chargeLogic.ts";
import ChargesCard from "./charges/charges-card.tsx";
import InvoiceExtras from "./charges/invoice-extras.tsx";
import RateBuilder from "./charges/rate-builder.tsx";
import { pricesFromPicks, type RatePicks } from "../_lib/rate-picks.ts";

type InvoiceStatus = Doc<"invoices">["status"];

const STATUS_META: Record<InvoiceStatus, { label: string; color: string; icon: React.ElementType }> = {
  draft:   { label: "Draft",   color: "bg-gray-100 text-gray-600",   icon: FileText },
  sent:    { label: "Sent",    color: "bg-blue-100 text-blue-700",   icon: Clock },
  paid:    { label: "Paid",    color: "bg-green-100 text-green-800", icon: CheckCircle },
  overdue: { label: "Overdue", color: "bg-red-100 text-red-700",     icon: AlertCircle },
  void:    { label: "Void",    color: "bg-gray-100 text-gray-600",   icon: FileText },
};

// Whole dollars hide extras like $12.50, so show cents
const fmt = (n: number) => fmtCents(Math.round(n * 100));

type Props = { leadId: Id<"leads">; residentName: string; locationId?: Id<"locations"> };

export default function BillingTab({ leadId, residentName, locationId }: Props) {
  const rate = useQuery(api.billing.getRate, { leadId });
  const invoices = useQuery(api.billing.listInvoices, { leadId });
  const summary = useQuery(api.billing.getBillingSummary, { leadId });
  const upsertRate = useMutation(api.billing.upsertRate);
  const createInvoice = useMutation(api.billing.createInvoice);
  const updateStatus = useMutation(api.billing.updateInvoiceStatus);
  const deleteInvoice = useMutation(api.billing.deleteInvoice);

  const [editingRate, setEditingRate] = useState(false);
  const [rateForm, setRateForm] = useState({ roomRate: "", careRate: "", otherRate: "", otherLabel: "", effectiveDate: "", notes: "" });
  const [picks, setPicks] = useState<RatePicks>({});
  const [savingRate, setSavingRate] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [invForm, setInvForm] = useState({
    periodStart: "", periodEnd: "", roomCharge: "", careCharge: "", otherCharge: "", otherLabel: "", dueDate: "", notes: "",
  });
  const [includeCharges, setIncludeCharges] = useState(true);
  const [savingInv, setSavingInv] = useState(false);
  const [expanded, setExpanded] = useState<Id<"invoices"> | null>(null);
  const extras = useQuery(
    api.charges.previewForPeriod,
    createOpen && /^\d{4}-\d{2}-\d{2}$/.test(invForm.periodEnd) ? { leadId, periodEnd: invForm.periodEnd } : "skip",
  );

  const [statusDialog, setStatusDialog] = useState<{ id: Id<"invoices">; current: InvoiceStatus } | null>(null);
  const [newStatus, setNewStatus] = useState<InvoiceStatus>("paid");
  const [paidDate, setPaidDate] = useState(new Date().toISOString().slice(0, 10));
  const [paidAmount, setPaidAmount] = useState("");

  if (rate === undefined || invoices === undefined || summary === undefined) {
    return <div className="space-y-4"><Skeleton className="h-32 w-full" /><Skeleton className="h-48 w-full" /></div>;
  }

  // Non-billing roles can post extras but don't see rates or invoices
  if (summary === null) {
    return (
      <div className="space-y-4">
        <ChargesCard leadId={leadId} residentName={residentName} />
        <p className="text-center text-xs text-muted-foreground">Rates and invoices are only visible to the billing office.</p>
      </div>
    );
  }

  const startEditRate = () => {
    setRateForm({
      roomRate: String(rate?.roomRate ?? ""),
      careRate: String(rate?.careRate ?? ""),
      otherRate: String(rate?.otherRate ?? ""),
      otherLabel: rate?.otherLabel ?? "",
      effectiveDate: rate?.effectiveDate ?? new Date().toISOString().slice(0, 10),
      notes: rate?.notes ?? "",
    });
    setPicks({ apartment: rate?.apartment, careLevel: rate?.careLevel, medLevel: rate?.medLevel, incontinenceLevel: rate?.incontinenceLevel, addons: rate?.addons });
    setEditingRate(true);
  };

  const applyPicks = (next: RatePicks, prices: ReturnType<typeof pricesFromPicks>) => {
    setPicks(next);
    setRateForm((f) => ({
      ...f,
      roomRate: prices.roomRate ? String(prices.roomRate) : "",
      careRate: prices.careRate ? String(prices.careRate) : "",
      otherRate: prices.otherRate ? String(prices.otherRate) : "",
      otherLabel: prices.otherLabel,
    }));
  };

  const saveRate = async () => {
    setSavingRate(true);
    try {
      await upsertRate({
        leadId,
        roomRate: parseFloat(rateForm.roomRate) || 0,
        careRate: parseFloat(rateForm.careRate) || 0,
        otherRate: rateForm.otherRate ? parseFloat(rateForm.otherRate) : undefined,
        otherLabel: rateForm.otherLabel || undefined,
        effectiveDate: rateForm.effectiveDate,
        notes: rateForm.notes || undefined,
        apartment: picks.apartment,
        careLevel: picks.careLevel,
        medLevel: picks.medLevel,
        incontinenceLevel: picks.incontinenceLevel,
        addons: picks.addons,
      });
      toast.success("Rate saved");
      setEditingRate(false);
    } catch {
      toast.error("Failed to save rate");
    } finally {
      setSavingRate(false);
    }
  };

  const openCreateFromRate = () => {
    const now = new Date();
    const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
    const lastOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().slice(0, 10);
    setInvForm({
      periodStart: firstOfMonth,
      periodEnd: lastOfMonth,
      roomCharge: String(rate?.roomRate ?? ""),
      careCharge: String(rate?.careRate ?? ""),
      otherCharge: String(rate?.otherRate ?? ""),
      otherLabel: rate?.otherLabel ?? "",
      dueDate: lastOfMonth,
      notes: "",
    });
    setIncludeCharges(true);
    setCreateOpen(true);
  };

  const saveInvoice = async () => {
    setSavingInv(true);
    try {
      await createInvoice({
        leadId,
        periodStart: invForm.periodStart,
        periodEnd: invForm.periodEnd,
        roomCharge: parseFloat(invForm.roomCharge) || 0,
        careCharge: parseFloat(invForm.careCharge) || 0,
        otherCharge: invForm.otherCharge ? parseFloat(invForm.otherCharge) : undefined,
        otherLabel: invForm.otherLabel || undefined,
        dueDate: invForm.dueDate || undefined,
        notes: invForm.notes || undefined,
        includeCharges,
      });
      toast.success("Invoice created");
      setCreateOpen(false);
    } catch {
      toast.error("Failed to create invoice");
    } finally {
      setSavingInv(false);
    }
  };

  const handleUpdateStatus = async () => {
    if (!statusDialog) return;
    try {
      await updateStatus({
        id: statusDialog.id,
        status: newStatus,
        paidDate: newStatus === "paid" ? paidDate : undefined,
        paidAmount: newStatus === "paid" && paidAmount ? parseFloat(paidAmount) : undefined,
      });
      toast.success("Status updated");
      setStatusDialog(null);
    } catch {
      toast.error("Failed to update status");
    }
  };

  const handleDelete = async (id: Id<"invoices">) => {
    try {
      await deleteInvoice({ id });
      toast.success("Invoice deleted");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to delete";
      toast.error(msg);
    }
  };

  const totalMonthly = (rate?.roomRate ?? 0) + (rate?.careRate ?? 0) + (rate?.otherRate ?? 0);
  const pickedNames = rate
    ? [rate.apartment, rate.careLevel, rate.medLevel, rate.incontinenceLevel].filter((n): n is string => !!n)
    : [];

  return (
    <div className="space-y-4">
      {/* Summary cards */}
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: "Total Billed", value: fmt(summary.totalBilled), color: "text-foreground" },
            { label: "Total Paid", value: fmt(summary.totalPaid), color: "text-green-700" },
            { label: "Outstanding", value: fmt(summary.totalOutstanding), color: summary.totalOutstanding > 0 ? "text-orange-700" : "text-foreground" },
            { label: "Overdue", value: String(summary.overdueCount), color: summary.overdueCount > 0 ? "text-red-700" : "text-foreground" },
          ].map((s) => (
            <Card key={s.label}>
              <CardContent className="pt-4 pb-3">
                <p className="text-xs text-muted-foreground">{s.label}</p>
                <p className={`text-xl font-bold mt-0.5 ${s.color}`}>{s.value}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Monthly Rate */}
      <ChargesCard leadId={leadId} residentName={residentName} />

      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm flex items-center gap-2">
              <DollarSign className="w-4 h-4 text-primary" /> Monthly Rate
            </CardTitle>
            {!editingRate && (
              <Button size="sm" variant="ghost" onClick={startEditRate} className="gap-1.5 text-xs">
                <Pencil className="w-3.5 h-3.5" /> {rate ? "Edit" : "Set Rate"}
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="pb-4">
          {editingRate ? (
            <div className="space-y-3">
              <RateBuilder locationId={locationId} picks={picks} onChange={applyPicks} />
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Room Rate / mo</Label>
                  <Input placeholder="3500" value={rateForm.roomRate} onChange={(e) => setRateForm((f) => ({ ...f, roomRate: e.target.value }))} className="h-8 text-sm" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Care Level Rate / mo</Label>
                  <Input placeholder="1200" value={rateForm.careRate} onChange={(e) => setRateForm((f) => ({ ...f, careRate: e.target.value }))} className="h-8 text-sm" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Other Charge / mo (optional)</Label>
                  <Input placeholder="200" value={rateForm.otherRate} onChange={(e) => setRateForm((f) => ({ ...f, otherRate: e.target.value }))} className="h-8 text-sm" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Other Charge Label</Label>
                  <Input placeholder="Laundry service" value={rateForm.otherLabel} onChange={(e) => setRateForm((f) => ({ ...f, otherLabel: e.target.value }))} className="h-8 text-sm" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Effective Date</Label>
                  <Input type="date" value={rateForm.effectiveDate} onChange={(e) => setRateForm((f) => ({ ...f, effectiveDate: e.target.value }))} className="h-8 text-sm" />
                </div>
              </div>
              <Textarea placeholder="Notes..." value={rateForm.notes} onChange={(e) => setRateForm((f) => ({ ...f, notes: e.target.value }))} rows={2} />
              <div className="flex gap-2">
                <Button size="sm" onClick={saveRate} disabled={savingRate}>{savingRate ? "Saving..." : "Save Rate"}</Button>
                <Button size="sm" variant="ghost" onClick={() => setEditingRate(false)}>Cancel</Button>
              </div>
            </div>
          ) : rate ? (
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <p className="text-xs text-muted-foreground">Room</p>
                  <p className="font-semibold">{fmt(rate.roomRate)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Care Level</p>
                  <p className="font-semibold">{fmt(rate.careRate)}</p>
                </div>
                {rate.otherRate ? (
                  <div>
                    <p className="text-xs text-muted-foreground">{rate.otherLabel ?? "Other"}</p>
                    <p className="font-semibold">{fmt(rate.otherRate)}</p>
                  </div>
                ) : null}
              </div>
              <div className="flex items-center justify-between pt-1 border-t">
                <p className="text-sm font-bold">Monthly Total: {fmt(totalMonthly)}</p>
                {rate.effectiveDate && (
                  <p className="text-xs text-muted-foreground">Effective {rate.effectiveDate}</p>
                )}
              </div>
              {pickedNames.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {pickedNames.map((n) => <Badge key={n} variant="secondary" className="font-normal">{n}</Badge>)}
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No rate set. Click "Set Rate" to configure billing.</p>
          )}
        </CardContent>
      </Card>

      {/* Invoices */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm">Invoices</CardTitle>
            <Button size="sm" onClick={openCreateFromRate} className="gap-1.5 text-xs">
              <Plus className="w-3.5 h-3.5" /> New Invoice
            </Button>
          </div>
        </CardHeader>
        <CardContent className="pb-2">
          {invoices.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4 text-center">No invoices yet.</p>
          ) : (
            <div className="space-y-2">
              {invoices.map((inv) => {
                const meta = STATUS_META[inv.status];
                const StatusIcon = meta.icon;
                return (
                  <div key={inv._id} className="border rounded-lg">
                  <div className="flex items-center gap-3 px-3 py-2.5">
                    <StatusIcon className="w-4 h-4 text-muted-foreground shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium">{inv.invoiceNumber}</span>
                        <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${meta.color}`}>
                          {meta.label}
                        </span>
                        {inv.extrasCharge ? (
                          <button type="button" onClick={() => setExpanded(expanded === inv._id ? null : inv._id)} className="text-[11px] text-primary hover:underline cursor-pointer">
                            {expanded === inv._id ? "Hide" : "Show"} extras ({fmtCents(Math.round(inv.extrasCharge * 100))})
                          </button>
                        ) : null}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {inv.periodStart} → {inv.periodEnd}
                        {inv.dueDate ? ` · Due ${inv.dueDate}` : ""}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-semibold">{fmt(inv.totalAmount)}</p>
                      {inv.status === "paid" && inv.paidDate && (
                        <p className="text-[10px] text-muted-foreground">
                          Paid {format(new Date(inv.paidDate), "MMM d")}
                        </p>
                      )}
                    </div>
                    <div className="flex gap-1 shrink-0">
                      <Button
                        size="sm" variant="ghost"
                        className="h-7 w-7 p-0 text-xs"
                        onClick={() => { setStatusDialog({ id: inv._id, current: inv.status }); setNewStatus("paid"); setPaidDate(new Date().toISOString().slice(0, 10)); setPaidAmount(String(inv.totalAmount)); }}
                      >
                        <Pencil className="w-3 h-3" />
                      </Button>
                      {inv.status !== "paid" && (
                        <Button
                          size="sm" variant="ghost"
                          className="h-7 w-7 p-0 text-destructive hover:text-destructive"
                          onClick={() => handleDelete(inv._id)}
                        >
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      )}
                    </div>
                  </div>
                  {expanded === inv._id && <InvoiceExtras invoiceId={inv._id} />}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Create Invoice Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>New Invoice</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Period Start</Label>
                <Input type="date" value={invForm.periodStart} onChange={(e) => setInvForm((f) => ({ ...f, periodStart: e.target.value }))} className="h-8 text-sm" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Period End</Label>
                <Input type="date" value={invForm.periodEnd} onChange={(e) => setInvForm((f) => ({ ...f, periodEnd: e.target.value }))} className="h-8 text-sm" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Room Charge</Label>
                <Input placeholder="3500" value={invForm.roomCharge} onChange={(e) => setInvForm((f) => ({ ...f, roomCharge: e.target.value }))} className="h-8 text-sm" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Care Charge</Label>
                <Input placeholder="1200" value={invForm.careCharge} onChange={(e) => setInvForm((f) => ({ ...f, careCharge: e.target.value }))} className="h-8 text-sm" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Other Charge</Label>
                <Input placeholder="0" value={invForm.otherCharge} onChange={(e) => setInvForm((f) => ({ ...f, otherCharge: e.target.value }))} className="h-8 text-sm" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Other Label</Label>
                <Input placeholder="Laundry" value={invForm.otherLabel} onChange={(e) => setInvForm((f) => ({ ...f, otherLabel: e.target.value }))} className="h-8 text-sm" />
              </div>
              <div className="space-y-1 col-span-2">
                <Label className="text-xs">Due Date</Label>
                <Input type="date" value={invForm.dueDate} onChange={(e) => setInvForm((f) => ({ ...f, dueDate: e.target.value }))} className="h-8 text-sm" />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Notes</Label>
              <Textarea rows={2} value={invForm.notes} onChange={(e) => setInvForm((f) => ({ ...f, notes: e.target.value }))} placeholder="Optional notes..." />
            </div>
            {extras && extras.count > 0 && (
              <label className="flex items-start gap-2 rounded-lg border px-3 py-2 text-sm cursor-pointer">
                <Checkbox checked={includeCharges} onCheckedChange={(c) => setIncludeCharges(c === true)} className="mt-0.5" />
                <span>
                  Include {extras.count} extra charge{extras.count === 1 ? "" : "s"} ({fmtCents(extras.totalCents)})
                  <span className="block text-xs text-muted-foreground">Everything not yet invoiced, dated on or before the period end</span>
                </span>
              </label>
            )}
            <p className="text-sm font-semibold">
              Total: {fmtCents(Math.round(((parseFloat(invForm.roomCharge) || 0) + (parseFloat(invForm.careCharge) || 0) + (parseFloat(invForm.otherCharge) || 0)) * 100) + (includeCharges ? extras?.totalCents ?? 0 : 0))}
            </p>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={saveInvoice} disabled={savingInv}>{savingInv ? "Creating..." : "Create Invoice"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Update Status Dialog */}
      <Dialog open={!!statusDialog} onOpenChange={() => setStatusDialog(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Update Invoice Status</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label className="text-xs">New Status</Label>
              <Select value={newStatus} onValueChange={(v) => setNewStatus(v as InvoiceStatus)}>
                <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(["draft", "sent", "paid", "overdue", "void"] as const).map((s) => (
                    <SelectItem key={s} value={s}>{STATUS_META[s].label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {newStatus === "paid" && (
              <>
                <div className="space-y-1">
                  <Label className="text-xs">Date Paid</Label>
                  <Input type="date" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} className="h-8 text-sm" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Amount Paid</Label>
                  <Input placeholder="Amount" value={paidAmount} onChange={(e) => setPaidAmount(e.target.value)} className="h-8 text-sm" />
                </div>
              </>
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setStatusDialog(null)}>Cancel</Button>
            <Button onClick={handleUpdateStatus}>Update</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
