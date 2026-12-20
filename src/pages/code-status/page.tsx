import { useLogRosterPrint } from "@/hooks/use-record-access-log.ts";
import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, HeartPulse, Printer, Search, ShieldAlert } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { CODE_STATUS_SHORT, FORM_KIND_LABELS } from "@/convex/codeStatusLogic.ts";
import type { BoardFlag } from "@/convex/codeStatusLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import CodeStatusBadge from "@/components/code-status-badge.tsx";
import CommunityPicker from "@/components/community-picker.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { FLAG_COLORS, FLAG_LABELS } from "@/lib/code-status.ts";
import { displayDate, localToday } from "@/lib/day.ts";
import { cn } from "@/lib/utils.ts";

type Filter = "all" | "attention" | "limited";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All residents" },
  { id: "attention", label: "Needs attention" },
  { id: "limited", label: "DNR / limited" },
];
const ATTENTION = new Set<BoardFlag>(["not_on_file", "missing_order", "overdue"]);

/** Community-wide code status board: who is full code, who isn't, and whose paperwork needs work. */
export default function CodeStatusPage() {
  const navigate = useNavigate();
  const { homeId, choose } = useHomeCommunity();
  const [picked, setPicked] = useState<Id<"locations"> | null>(null);
  const today = localToday();
  const data = useQuery(api.codeStatus.board, { locationId: picked ?? homeId, today });
  useLogRosterPrint("Code status roster", data?.rows.length);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");

  const rows = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.rows.filter((r) => {
      if (q && !`${r.name} ${r.preferredName ?? ""} ${r.unitNumber ?? ""}`.toLowerCase().includes(q)) return false;
      if (filter === "attention") return r.flags.some((f) => ATTENTION.has(f));
      if (filter === "limited") return !!r.status && r.status !== "full_code" && r.status !== "unknown";
      return true;
    });
  }, [data, filter, search]);

  const stats = useMemo(() => {
    const all = data?.rows ?? [];
    return [
      { label: "Residents", value: all.length },
      { label: "Full code", value: all.filter((r) => r.status === "full_code").length },
      { label: "DNR / limited", value: all.filter((r) => r.status && r.status !== "full_code" && r.status !== "unknown").length },
      { label: "Needs attention", value: all.filter((r) => r.flags.some((f) => ATTENTION.has(f))).length, alert: true },
    ];
  }, [data]);

  return (
    <div className="h-full overflow-auto">
      <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-5">
        <div className="no-print flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2"><HeartPulse className="w-6 h-6 text-red-700" />Code Status</h1>
            <p className="text-sm text-muted-foreground">Every current resident's code status, signed forms and review dates.</p>
          </div>
          <div className="flex items-center gap-2">
            <CommunityPicker value={picked ?? homeId ?? null} onChange={(id) => { setPicked(id); choose(id); }} />
            <Button size="sm" variant="secondary" onClick={() => window.print()} disabled={!data?.rows.length} className="cursor-pointer">
              <Printer className="w-4 h-4" />Print list
            </Button>
          </div>
        </div>

        {data === undefined ? (
          <div className="space-y-3">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}</div>
        ) : data === null ? (
          <p className="text-sm text-muted-foreground">Pick a community to see code statuses.</p>
        ) : (
          <>
            <div className="no-print grid grid-cols-2 sm:grid-cols-4 gap-3">
              {stats.map((s) => (
                <Card key={s.label} className="py-4">
                  <CardContent className="px-4">
                    <p className={cn("text-2xl font-semibold tabular-nums", s.alert && s.value > 0 && "text-destructive")}>{s.value}</p>
                    <p className="text-xs text-muted-foreground">{s.label}</p>
                  </CardContent>
                </Card>
              ))}
            </div>

            <div className="no-print flex flex-wrap items-center gap-2">
              {FILTERS.map((f) => (
                <Button key={f.id} size="sm" variant={filter === f.id ? "default" : "ghost"} onClick={() => setFilter(f.id)} className="cursor-pointer">
                  {f.label}
                </Button>
              ))}
              <div className="relative ml-auto w-full sm:w-56">
                <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or unit" className="pl-8 h-9" />
              </div>
            </div>

            {data.rows.length === 0 ? (
              <Empty className="border rounded-xl no-print">
                <EmptyHeader>
                  <EmptyMedia variant="icon"><HeartPulse /></EmptyMedia>
                  <EmptyTitle>No current residents</EmptyTitle>
                  <EmptyDescription>Residents appear here once they're marked as moved in.</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : rows.length === 0 ? (
              <Empty className="border rounded-xl no-print">
                <EmptyHeader>
                  <EmptyMedia variant="icon"><CheckCircle2 /></EmptyMedia>
                  <EmptyTitle>Nothing here</EmptyTitle>
                  <EmptyDescription>No residents match this filter.</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <div className="no-print space-y-2">
                {rows.map((r) => (
                  <button
                    key={r.leadId}
                    onClick={() => navigate(`/leads/${r.leadId}?tab=medical`)}
                    className="w-full text-left rounded-xl border bg-card p-3 sm:p-4 hover:border-primary/40 hover:shadow-sm transition-all cursor-pointer"
                  >
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      <CodeStatusBadge status={r.status} />
                      <span className="font-semibold">{r.name}</span>
                      {r.unitNumber && <span className="text-xs text-muted-foreground">Unit {r.unitNumber}</span>}
                      <div className="flex flex-wrap gap-1.5 sm:ml-auto">
                        {r.flags.map((f) => (
                          <span key={f} className={cn("inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium", FLAG_COLORS[f])}>
                            {f !== "due_soon" && f !== "never_reviewed" && <ShieldAlert className="w-3 h-3" />}{FLAG_LABELS[f]}
                          </span>
                        ))}
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1.5">
                      {r.formKinds.length ? r.formKinds.map((k) => FORM_KIND_LABELS[k]).join(" · ") : "No signed forms recorded"}
                      {r.nextReview && ` · Next review ${displayDate(r.nextReview)}`}
                    </p>
                  </button>
                ))}
              </div>
            )}

            <PrintList rows={data.rows} today={today} />
          </>
        )}
      </div>
    </div>
  );
}

type Row = NonNullable<FunctionReturnType<typeof api.codeStatus.board>>["rows"][number];

/** Printable roster sorted by unit, for the nurses' station and emergency binder. */
function PrintList({ rows, today }: { rows: Row[]; today: string }) {
  const sorted = [...rows].sort((a, b) => (a.unitNumber ?? "").localeCompare(b.unitNumber ?? "", undefined, { numeric: true }) || a.name.localeCompare(b.name));
  return (
    <div className="print-area hidden print:block text-black">
      <h1 className="text-xl font-bold">Code Status List</h1>
      <p className="text-sm mb-3">Printed {displayDate(today)}. Confirm against the signed form before acting.</p>
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr className="border-b-2 border-black text-left">
            <th className="py-1 pr-2">Unit</th><th className="py-1 pr-2">Resident</th><th className="py-1 pr-2">Code status</th><th className="py-1">Details</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.leadId} className="border-b border-gray-400 align-top">
              <td className="py-1 pr-2">{r.unitNumber ?? ""}</td>
              <td className="py-1 pr-2">{r.name}</td>
              <td className="py-1 pr-2 font-bold">{CODE_STATUS_SHORT[r.status ?? "unknown"]}</td>
              <td className="py-1">{r.notes ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
