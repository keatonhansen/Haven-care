import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { format as formatDate, subMonths } from "date-fns";
import { toast } from "sonner";
import { AlertTriangle, BookOpen, Download, Landmark, Settings2, Users } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { FORMAT_LABELS, JOURNAL_COLUMNS, QUICKBOOKS_COLUMNS, type ExportFormat, type ExportKind } from "@/convex/billingExportLogic.ts";
import { formatCents } from "@/convex/chargeLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { downloadCsv } from "@/lib/download-csv.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import AccountsDialog from "./accounts-dialog.tsx";
import CustomerIds from "./customer-ids.tsx";

// The last 12 months, newest first; last month is the usual one to close
const MONTHS = Array.from({ length: 12 }, (_, i) => subMonths(new Date(), i)).map((d) => ({ value: formatDate(d, "yyyy-MM"), label: formatDate(d, "MMMM yyyy") }));

/** Monthly hand-off of invoices and payments to the community's accounting software. */
export default function AccountingExport({ locationId }: { locationId?: Id<"locations"> }) {
  const data = useQuery(api.billingExport.setup, { locationId });
  const exportMonth = useMutation(api.billingExport.exportMonth);
  const saveSettings = useMutation(api.billingExport.saveSettings);
  const [month, setMonth] = useState(MONTHS[1].value);
  const [busy, setBusy] = useState<ExportKind | null>(null);
  const [accountsOpen, setAccountsOpen] = useState(false);

  if (data === undefined) return <Skeleton className="h-72 w-full rounded-xl" />;
  if (data === null) return null;

  const format = data.format;
  const changeFormat = async (next: ExportFormat) => {
    try {
      await saveSettings({ locationId: data.locationId, format: next, accounts: Object.fromEntries(data.accounts.map((a) => [a.key, a.name])) });
    } catch (e) {
      toast.error(errorText(e, "Couldn't change the file type"));
    }
  };

  const run = async (kind: ExportKind) => {
    setBusy(kind);
    try {
      const res = await exportMonth({ locationId: data.locationId, month, kind, format });
      const label = MONTHS.find((m) => m.value === month)?.label ?? month;
      if (res.count === 0) {
        toast.info(kind === "invoices" ? `No sent or paid invoices for ${label}` : `No payments received in ${label}`);
        return;
      }
      downloadCsv(res.fileName, res.rows, res.format === "quickbooks" ? QUICKBOOKS_COLUMNS : JOURNAL_COLUMNS);
      const what = `${res.count} ${kind === "invoices" ? "invoice" : "payment"}${res.count === 1 ? "" : "s"} (${formatCents(res.totalCents)})`;
      if (res.missingIds > 0) toast.warning(`Exported ${what}. ${res.missingIds} resident${res.missingIds === 1 ? " has" : "s have"} no customer ID, so names were used.`);
      else toast.success(`Exported ${what}`);
    } catch (e) {
      toast.error(errorText(e, "Export failed"));
    } finally {
      setBusy(null);
    }
  };

  const linked = data.residents.filter((r) => r.externalId).length;

  return (
    <div className="space-y-4">
      {!data.vendorName ? (
        <div className="flex gap-2 rounded-lg border bg-muted/50 p-3 text-sm">
          <Landmark className="size-4 shrink-0 mt-0.5 text-primary" />
          <p>
            Which accounting software does {data.locationName} use? Add it on{" "}
            <Link to="/settings/integrations" className="font-medium text-primary underline-offset-2 hover:underline">Software Connections</Link>{" "}
            to track setup. These files import into most accounting software in the meantime.
          </p>
        </div>
      ) : data.connectionOff ? (
        <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle className="size-4 shrink-0 mt-0.5" />
          <p>The {data.vendorName} connection is turned off. Exports still work, but check with your accounting team before importing.</p>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2"><BookOpen className="size-4 text-primary" /> Month-end export{data.vendorName ? ` for ${data.vendorName}` : ""}</CardTitle>
          <CardDescription>Download a month&apos;s invoices and payments as a spreadsheet to import into your accounting software. Drafts and voided invoices are left out.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 [&>*]:min-w-0">
            <div className="space-y-1.5">
              <Label className="text-xs">Month</Label>
              <Select value={month} onValueChange={setMonth}>
                <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
                <SelectContent>{MONTHS.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">File type for invoices</Label>
              <Select value={format} onValueChange={(v) => changeFormat(v === "quickbooks" ? "quickbooks" : "journal")}>
                <SelectTrigger className="w-full min-w-0 cursor-pointer [&>span]:truncate"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(FORMAT_LABELS) as ExportFormat[]).map((f) => <SelectItem key={f} value={f}>{FORMAT_LABELS[f]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => run("invoices")} disabled={busy !== null} className="cursor-pointer">
              {busy === "invoices" ? <Spinner /> : <Download className="size-4" />} Invoices
            </Button>
            <Button variant="secondary" onClick={() => run("payments")} disabled={busy !== null} className="cursor-pointer">
              {busy === "payments" ? <Spinner /> : <Download className="size-4" />} Payments
            </Button>
            <Button variant="ghost" onClick={() => setAccountsOpen(true)} className="cursor-pointer sm:ml-auto">
              <Settings2 className="size-4" /> Account names
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Payments always download as journal entries. Every export is recorded in the Audit Log and the Software Connections sync log.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base flex items-center gap-2"><Users className="size-4 text-primary" /> Customer IDs</CardTitle>
            <span className="text-xs text-muted-foreground">{linked} of {data.residents.length} linked</span>
          </div>
          <CardDescription>Enter each resident&apos;s customer ID from the accounting software so imports match the right account. Residents without one are exported by name.</CardDescription>
        </CardHeader>
        <CardContent>
          <CustomerIds residents={data.residents} locationId={data.locationId} />
        </CardContent>
      </Card>

      {accountsOpen && <AccountsDialog locationId={data.locationId} format={format} accounts={data.accounts} onClose={() => setAccountsOpen(false)} />}
    </div>
  );
}
