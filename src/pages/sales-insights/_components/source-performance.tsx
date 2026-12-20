import type { FunctionReturnType } from "convex/server";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Share2 } from "lucide-react";
import type { api } from "@/convex/_generated/api.js";
import { SOURCE_LABELS, formatMoney } from "@/lib/sales-intel.ts";

type Intel = FunctionReturnType<typeof api.salesIntel.getSalesIntel>;

function rateTone(rate: number) {
  if (rate >= 20) return "text-green-700 dark:text-green-400";
  if (rate >= 8) return "text-amber-700 dark:text-amber-400";
  return "text-muted-foreground";
}

export default function SourcePerformance({ data }: { data: Intel }) {
  const rows = data.bySource;
  if (rows.length === 0) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon"><Share2 /></EmptyMedia>
          <EmptyTitle>No leads in this period</EmptyTitle>
          <EmptyDescription>Referral source results appear once leads are added with a source.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  const chart = rows.map((r) => ({ name: SOURCE_LABELS[r.source] ?? r.source, Leads: r.leads, Toured: r.toured, "Move-ins": r.moveIns }));
  const unknown = rows.find((r) => r.source === "unknown");

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Leads to move-ins by source</CardTitle></CardHeader>
        <CardContent>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={chart} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
              <XAxis dataKey="name" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
              <Tooltip contentStyle={{ fontSize: 12 }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="Leads" fill="var(--chart-3)" radius={[3, 3, 0, 0]} />
              <Bar dataKey="Toured" fill="var(--chart-2)" radius={[3, 3, 0, 0]} />
              <Bar dataKey="Move-ins" fill="var(--chart-1)" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

      <div className="border rounded-xl bg-card overflow-x-auto">
        <table className="w-full text-sm min-w-[680px]">
          <thead className="text-xs text-muted-foreground border-b bg-muted/40">
            <tr>
              {["Source", "Leads", "Toured", "Move-ins", "Conversion", "Spend", "Cost / lead", "Cost / move-in", "Avg days"].map((h, i) => (
                <th key={h} className={`px-3 py-2 font-medium ${i === 0 ? "text-left" : "text-right"}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={r.source}>
                <td className="px-3 py-2.5 font-medium">{SOURCE_LABELS[r.source] ?? r.source}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{r.leads}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{r.toured} <span className="text-xs text-muted-foreground">({r.tourRate}%)</span></td>
                <td className="px-3 py-2.5 text-right tabular-nums">{r.moveIns}</td>
                <td className={`px-3 py-2.5 text-right tabular-nums font-semibold ${rateTone(r.conversionRate)}`}>{r.conversionRate}%</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{r.spend > 0 ? formatMoney(r.spend) : "-"}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{formatMoney(r.costPerLead)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{formatMoney(r.costPerMoveIn)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{r.avgDaysToMoveIn ?? "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {unknown && (
        <p className="text-xs text-muted-foreground">
          {unknown.leads} lead{unknown.leads === 1 ? " has" : "s have"} no source set. Add a source on the lead to improve these numbers.
        </p>
      )}
    </div>
  );
}
