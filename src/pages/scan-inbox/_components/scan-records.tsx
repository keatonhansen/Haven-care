import { useState } from "react";
import { Link } from "react-router-dom";
import { usePaginatedQuery, useQuery } from "convex/react";
import { format } from "date-fns";
import { AlertTriangle, ExternalLink, FileText, Lock, Printer, ScanLine, Smartphone } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { cn } from "@/lib/utils.ts";
import { targetLabel } from "../_lib/inbox.ts";
import SourceBadge from "./source-badge.tsx";

const SOURCE_FILTERS = [
  { id: "all", label: "All" },
  { id: "fax", label: "Faxes" },
  { id: "scan", label: "Printer scans" },
  { id: "app", label: "In-app" },
] as const;
type SourceFilter = (typeof SOURCE_FILTERS)[number]["id"];

const STATUS_TEXT: Record<string, { label: string; className: string }> = {
  reading: { label: "Reading", className: "text-muted-foreground" },
  ready: { label: "Waiting to file", className: "text-amber-700 dark:text-amber-400" },
  failed: { label: "Needs a look", className: "text-destructive" },
  filed: { label: "Filed", className: "text-emerald-700 dark:text-emerald-400" },
  dismissed: { label: "Removed", className: "text-muted-foreground" },
};

/** Emails that brought nothing into the inbox, so a fax with no attachment isn't lost quietly. */
function ProblemList({ locationId }: { locationId: Id<"locations"> }) {
  const problems = useQuery(api.scanIntake.problems, { locationId });
  if (!problems?.length) return null;
  return (
    <div className="space-y-1.5 rounded-xl bg-amber-50 p-3 text-amber-900">
      <p className="flex items-center gap-1.5 text-sm font-medium"><AlertTriangle className="size-4" />Emails that didn't bring a document</p>
      {problems.map((p) => (
        <p key={p._id} className="text-xs">
          {format(new Date(p.receivedAt), "MMM d, h:mm a")} · {p.sender || "Unknown sender"}{p.subject ? ` · "${p.subject}"` : ""}: {p.problem}
        </p>
      ))}
    </div>
  );
}

/** Every scan and fax a community received, with where it was filed. */
export default function ScanRecords({ locationId }: { locationId: Id<"locations"> }) {
  const [source, setSource] = useState<SourceFilter>("all");
  const { results: shown, status, loadMore } = usePaginatedQuery(
    api.scanIntake.records,
    { locationId, source: source === "all" ? undefined : source },
    { initialNumItems: 40 },
  );

  return (
    <div className="space-y-4">
      <ProblemList locationId={locationId} />
      <div className="inline-flex w-fit rounded-lg border bg-muted/40 p-0.5">
        {SOURCE_FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setSource(f.id)}
            className={cn("cursor-pointer rounded-md px-3 py-1 text-xs font-medium transition-colors", source === f.id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
          >
            {f.label}
          </button>
        ))}
      </div>

      {status === "LoadingFirstPage" ? (
        <div className="space-y-2">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-14 w-full rounded-lg" />)}</div>
      ) : shown.length === 0 && status === "Exhausted" ? (
        <Empty className="rounded-xl border border-dashed">
          <EmptyHeader>
            <EmptyMedia variant="icon">{source === "fax" ? <Printer /> : <ScanLine />}</EmptyMedia>
            <EmptyTitle>{source === "all" ? "Nothing received yet" : "Nothing here yet"}</EmptyTitle>
            <EmptyDescription>Scans and faxes appear here as soon as they arrive.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="divide-y rounded-xl border bg-card">
          {shown.map((r) => {
            const st = STATUS_TEXT[r.status] ?? STATUS_TEXT.reading;
            const to = r.filedLeadId ? `/leads/${r.filedLeadId}?tab=documents` : r.status === "filed" && !r.restricted ? "/compliance?tab=certifications" : null;
            return (
              <div key={r._id} className="flex items-start gap-3 px-3 py-2.5">
                <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                  {r.restricted ? <Lock className="size-4" /> : r.source === "app" ? <Smartphone className="size-4" /> : <FileText className="size-4" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="truncate text-sm font-medium">{r.fileName}</span>
                    {r.fileUrl && (
                      <a href={r.fileUrl} target="_blank" rel="noopener noreferrer" className="cursor-pointer text-muted-foreground hover:text-foreground" title="Open document"><ExternalLink className="size-3.5" /></a>
                    )}
                    <SourceBadge source={r.source} />
                  </div>
                  <p className="truncate text-xs text-muted-foreground">
                    {format(new Date(r.receivedAt), "MMM d, yyyy h:mm a")} · from {r.sender}{r.subject ? ` · "${r.subject}"` : ""}
                  </p>
                  {r.status === "filed" && (
                    <p className="text-xs">
                      {targetLabel(r.filedTarget) ?? "Document"}
                      {r.filedPersonName && <> for {to ? <Link to={to} className="cursor-pointer font-medium underline-offset-2 hover:underline">{r.filedPersonName}</Link> : r.filedPersonName}</>}
                      {r.filedByName && <span className="text-muted-foreground"> · filed by {r.filedByName}</span>}
                    </p>
                  )}
                  {r.restricted && <p className="text-xs text-muted-foreground">Staff paperwork</p>}
                </div>
                <Badge variant="secondary" className={cn("shrink-0", st.className)}>{st.label}</Badge>
              </div>
            );
          })}
        </div>
      )}
      {status === "CanLoadMore" && (
        <Button variant="secondary" onClick={() => loadMore(40)} className="w-full cursor-pointer">Load more</Button>
      )}
    </div>
  );
}
