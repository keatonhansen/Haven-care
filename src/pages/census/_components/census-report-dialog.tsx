import { useState } from "react";
import { useConvex, useQuery } from "convex/react";
import { format, parseISO } from "date-fns";
import { Building2, FileDown, FileText } from "lucide-react";
import { toast } from "sonner";
import { plural } from "@/lib/plural.ts";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { exportSectionsPDF } from "@/lib/survey-export.ts";
import { todayLocal } from "@/pages/time-clock/_lib/format.ts";
import { censusSections, comparisonSection, summaryRows, type CensusMonth } from "../_lib/census-report.ts";

const MONTH_COUNT = 13;

function monthOptions(today: string) {
  const y = +today.slice(0, 4);
  const m = +today.slice(5, 7) - 1;
  return Array.from({ length: MONTH_COUNT }, (_, i) => {
    const d = new Date(y, m - i, 1);
    const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    return { value, label: `${format(d, "MMMM yyyy")}${i === 0 ? " (so far)" : ""}` };
  });
}

const KICKER = "Monthly census report";

/** Button + dialog to preview and download a community's monthly census PDF. */
export default function CensusReportDialog({ locationId }: { locationId: Id<"locations"> }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm" className="cursor-pointer"><FileText className="size-4 mr-1.5" />Monthly report</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Monthly census report</DialogTitle>
          <DialogDescription>Occupancy, move-ins and move-outs, waitlist and turnover times for one month.</DialogDescription>
        </DialogHeader>
        {/* Only subscribe while the dialog is open */}
        {open && <ReportBody locationId={locationId} />}
      </DialogContent>
    </Dialog>
  );
}

function ReportBody({ locationId }: { locationId: Id<"locations"> }) {
  const convex = useConvex();
  const [today] = useState(todayLocal);
  const options = monthOptions(today);
  // Default to last month: the most common report is the month just closed
  const [month, setMonth] = useState(options[1].value);
  const [busy, setBusy] = useState<"one" | "all" | null>(null);
  const me = useQuery(api.users.getCurrentUser);
  const report = useQuery(api.censusReport.monthly, { locationId, month, today });
  const communities = useQuery(api.censusReport.communities, report?.canPrintAll ? {} : "skip");
  const preparedBy = me?.name ?? me?.email ?? "Staff";
  const monthLabel = options.find((o) => o.value === month)?.label.replace(" (so far)", "") ?? month;

  const run = async (kind: "one" | "all", task: () => Promise<void>) => {
    setBusy(kind);
    try {
      await task();
    } catch {
      toast.error("Couldn't create the PDF. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  };

  const downloadOne = (r: CensusMonth) =>
    run("one", () => exportSectionsPDF(`${r.locationName} Census - ${monthLabel}`, subtitle(r), censusSections(r), preparedBy, { kicker: KICKER, continuous: true }));

  const downloadAll = () =>
    run("all", async () => {
      const list = communities ?? [];
      const reports = (await Promise.all(list.map((c) => convex.query(api.censusReport.monthly, { locationId: c._id, month, today }))))
        .filter((r): r is CensusMonth => r !== null);
      if (reports.length === 0) throw new Error("No communities");
      const sections = [comparisonSection(reports), ...reports.flatMap((r) => censusSections(r, true))];
      await exportSectionsPDF(`All Communities Census - ${monthLabel}`, plural(reports.length, "community", "communities"), sections, preparedBy, { kicker: KICKER, continuous: true });
    });

  return (
    <div className="space-y-4 min-w-0">
      <Select value={month} onValueChange={setMonth}>
        <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
        <SelectContent>{options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
      </Select>

      {report === undefined ? (
        <div className="space-y-2">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-6 w-full" />)}</div>
      ) : report === null ? (
        <p className="text-sm text-muted-foreground">This report isn't available for that month.</p>
      ) : (
        <>
          <div className="rounded-lg border divide-y text-sm">
            <p className="px-3 py-2 font-medium bg-muted/50 rounded-t-lg">{report.locationName}</p>
            {summaryRows(report).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 px-3 py-1.5">
                <span className="text-muted-foreground">{k}</span>
                <span className="tabular-nums text-right">{v}</span>
              </div>
            ))}
          </div>
          {report.isPartial && <p className="text-xs text-muted-foreground">This month isn't over yet. Numbers are through today.</p>}
          <div className="flex flex-col sm:flex-row gap-2">
            <Button className="flex-1 cursor-pointer" disabled={busy !== null} onClick={() => downloadOne(report)}>
              {busy === "one" ? <Spinner className="mr-1.5" /> : <FileDown className="size-4 mr-1.5" />}Download PDF
            </Button>
            {report.canPrintAll && (communities?.length ?? 0) > 1 && (
              <Button variant="secondary" className="flex-1 cursor-pointer" disabled={busy !== null || !communities} onClick={downloadAll}>
                {busy === "all" ? <Spinner className="mr-1.5" /> : <Building2 className="size-4 mr-1.5" />}All {communities?.length} communities
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function subtitle(r: CensusMonth) {
  const range = `${format(parseISO(r.start), "MMM d")} to ${format(parseISO(r.end), "MMM d, yyyy")}`;
  return r.isPartial ? `${range} (month in progress)` : range;
}
