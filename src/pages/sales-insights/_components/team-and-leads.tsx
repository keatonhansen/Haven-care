import type { FunctionReturnType } from "convex/server";
import { Link } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import { Flame, Users } from "lucide-react";
import type { api } from "@/convex/_generated/api.js";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import LeadScoreBadge from "@/components/lead-score-badge.tsx";
import { SOURCE_LABELS, STAGE_LABELS } from "@/lib/sales-intel.ts";

type Intel = FunctionReturnType<typeof api.salesIntel.getSalesIntel>;

export function TeamPerformance({ data }: { data: Intel }) {
  if (data.byStaff.length === 0) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon"><Users /></EmptyMedia>
          <EmptyTitle>No team activity yet</EmptyTitle>
          <EmptyDescription>Assign leads to salespeople to compare their results.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <div className="space-y-2">
      <div className="border rounded-xl bg-card overflow-x-auto">
        <table className="w-full text-sm min-w-[620px]">
          <thead className="text-xs text-muted-foreground border-b bg-muted/40">
            <tr>
              {["Salesperson", "Leads", "Active", "Touches (30d)", "Calls (30d)", "Toured", "Move-ins", "Conversion", "Avg score"].map((h, i) => (
                <th key={h} className={`px-3 py-2 font-medium ${i === 0 ? "text-left" : "text-right"}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {data.byStaff.map((s) => (
              <tr key={s.userId}>
                <td className="px-3 py-2.5 font-medium truncate max-w-48">{s.name}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{s.leads}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{s.activeLeads}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{s.touches30d}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{s.calls30d}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{s.toured}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{s.moveIns}</td>
                <td className="px-3 py-2.5 text-right tabular-nums font-semibold">{s.conversionRate}%</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{s.avgScore ?? "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">Leads without an assigned salesperson are credited to whoever entered them.</p>
    </div>
  );
}

export function HotLeads({ data }: { data: Intel }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2"><Flame className="w-4 h-4 text-rose-700" /> Top leads to work</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        {data.hotLeads.length === 0 ? (
          <p className="px-6 pb-4 text-sm text-muted-foreground">No active leads in this period.</p>
        ) : (
          <div className="divide-y">
            {data.hotLeads.map((l) => (
              <Link key={l.leadId} to={`/leads/${l.leadId}`} className="flex items-center gap-3 px-6 py-2.5 hover:bg-accent/50 transition-colors cursor-pointer">
                <LeadScoreBadge score={l.score} tier={l.tier} className="shrink-0 w-12 justify-center" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{l.name}</p>
                  <p className="text-xs text-muted-foreground truncate">
                    {STAGE_LABELS[l.stage]} · {SOURCE_LABELS[l.source]} · {l.ownerName}
                  </p>
                </div>
                <span className="text-xs text-muted-foreground shrink-0 hidden sm:inline">
                  {l.lastTouchAt ? `Last touch ${formatDistanceToNow(new Date(l.lastTouchAt), { addSuffix: true })}` : "Never contacted"}
                </span>
              </Link>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
