import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { format, subDays } from "date-fns";
import { toast } from "sonner";
import { AlertTriangle, Download, FileText, Inbox, Printer, Search } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { RECORD_KINDS, RECORD_LABEL } from "@/convex/maintOverviewLogic.ts";
import type { RecordKind } from "@/convex/maintOverviewLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { exportSectionCSV, exportSectionsPDF } from "@/lib/survey-export.ts";
import type { ReportSection } from "@/lib/survey-export.ts";
import { cn } from "@/lib/utils.ts";
import { plural } from "@/lib/plural.ts";
import { whenText } from "../_lib/overview.ts";

type Props = { locationId: Id<"locations">; today: string; communityName: string; preparedBy: string };

/** Local calendar day to the UTC instant at its start (or end). */
const dayStartIso = (day: string) => new Date(`${day}T00:00:00`).toISOString();
const dayEndIso = (day: string) => new Date(`${day}T23:59:59.999`).toISOString();

export default function RecordsTab({ locationId, today, communityName, preparedBy }: Props) {
  const [from, setFrom] = useState(() => format(subDays(new Date(`${today}T12:00:00`), 30), "yyyy-MM-dd"));
  const [to, setTo] = useState(today);
  const [kinds, setKinds] = useState<RecordKind[]>([...RECORD_KINDS]);
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [search, setSearch] = useState("");

  const valid = from && to && from <= to;
  const result = useQuery(
    api.maintOverview.records,
    valid && kinds.length > 0 ? { locationId, from, to, startIso: dayStartIso(from), endIso: dayEndIso(to), kinds } : "skip",
  );

  // Search and the flagged toggle narrow an already bounded, unpaginated result
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (result?.rows ?? []).filter((r) =>
      (!flaggedOnly || r.flagged) && (!q || `${r.title} ${r.detail} ${r.by}`.toLowerCase().includes(q)));
  }, [result, search, flaggedOnly]);

  const toggle = (k: RecordKind) => setKinds((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));

  const section = (): ReportSection => ({
    title: "Maintenance records",
    summary: [`${communityName}`, `${whenText(from)} to ${whenText(to)}`, plural(rows.length, "record"), kinds.length === RECORD_KINDS.length ? "All types" : kinds.map((k) => RECORD_LABEL[k]).join(", ")],
    head: ["Date", "Type", "Record", "Details", "By", "Flag"],
    body: rows.map((r) => [whenText(r.when), RECORD_LABEL[r.kind], r.title, r.detail, r.by, r.flagged ? "Yes" : ""]),
    emptyText: "No records in this range",
  });

  const exportPdf = async () => {
    try {
      await exportSectionsPDF("Maintenance records", `${communityName} · ${whenText(from)} to ${whenText(to)}`, [section()], preparedBy, { kicker: "Maintenance documentation" });
    } catch {
      toast.error("Couldn't create the PDF");
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border bg-card p-4 space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="rec-from" className="text-xs">From</Label>
            <Input id="rec-from" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="h-9 w-40" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="rec-to" className="text-xs">To</Label>
            <Input id="rec-to" type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className="h-9 w-40" />
          </div>
          <div className="relative flex-1 min-w-48">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search records" className="h-9 pl-8" />
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {RECORD_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kinds.includes(k)}
              onClick={() => toggle(k)}
              className={cn("rounded-full border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                kinds.includes(k) ? "bg-primary text-primary-foreground border-primary" : "bg-background text-muted-foreground hover:bg-muted")}
            >
              {RECORD_LABEL[k]}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={flaggedOnly}
            onClick={() => setFlaggedOnly((f) => !f)}
            className={cn("rounded-full border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer inline-flex items-center gap-1",
              flaggedOnly ? "bg-red-600 text-white border-red-600" : "bg-background text-muted-foreground hover:bg-muted")}
          >
            <AlertTriangle className="w-3 h-3" />Flagged only
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-muted-foreground flex-1">
          {result === undefined && valid && kinds.length > 0 ? "Loading…" : `${rows.length} record${rows.length === 1 ? "" : "s"}`}
        </p>
        <Button size="sm" variant="secondary" disabled={rows.length === 0} onClick={() => exportSectionCSV(section())} className="cursor-pointer"><Download className="w-4 h-4" />Export CSV</Button>
        <Button size="sm" variant="secondary" disabled={rows.length === 0} onClick={exportPdf} className="cursor-pointer"><Printer className="w-4 h-4" />Print PDF</Button>
      </div>

      {result?.error && <p className="text-sm text-destructive">{result.error}</p>}
      {result && result.truncated.length > 0 && (
        <p className={cn("rounded-lg border px-3 py-2 text-xs", "bg-amber-50 text-amber-900 border-amber-200")}>
          Showing the newest 300 {result.truncated.map((k) => RECORD_LABEL[k].toLowerCase()).join(", ")} records. Narrow the dates to see the rest.
        </p>
      )}

      {!valid ? (
        <p className="text-sm text-muted-foreground">Pick a start date before the end date.</p>
      ) : kinds.length === 0 ? (
        <p className="text-sm text-muted-foreground">Pick at least one record type.</p>
      ) : result === undefined ? (
        <div className="space-y-2">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}</div>
      ) : rows.length === 0 ? (
        <Empty className="border rounded-2xl">
          <EmptyHeader>
            <EmptyMedia variant="icon"><Inbox /></EmptyMedia>
            <EmptyTitle>No records found</EmptyTitle>
            <EmptyDescription>Try a wider date range or more record types.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="rounded-2xl border bg-card divide-y">
          {rows.map((r) => (
            <li key={`${r.kind}-${r.id}`} className="flex items-start gap-3 px-3 py-2.5 sm:px-4">
              <FileText className={cn("w-4 h-4 mt-0.5 shrink-0", r.flagged ? "text-red-700" : "text-muted-foreground")} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <p className="text-sm font-medium break-words">{r.title}</p>
                  <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">{RECORD_LABEL[r.kind]}</span>
                  {r.flagged && <span className="rounded border px-1.5 py-0.5 text-[11px] font-medium bg-red-50 text-red-800 border-red-200">Flagged</span>}
                </div>
                {r.detail && <p className="text-xs text-muted-foreground text-pretty break-words line-clamp-2">{r.detail}</p>}
                <p className="text-[11px] text-muted-foreground mt-0.5">{whenText(r.when)} · {r.by}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
