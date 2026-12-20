import { useState } from "react";
import { useQuery } from "convex/react";
import { addMonths, format } from "date-fns";
import { ChevronLeft, ChevronRight, Download, FileBarChart } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { INFECTION_LABELS } from "@/convex/infectionControlLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { runPdf } from "@/lib/pdf.ts";
import { printMonthlyReport } from "../_lib/print.ts";
import { dayText } from "../_lib/format.ts";

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl border bg-card p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-lg font-semibold tabular-nums">{value}</p>
    </div>
  );
}

/** Month-by-month surveillance totals for the QA committee and surveyors. */
export default function MonthlyReport({ locationId }: { locationId: Id<"locations"> }) {
  const [monthStart, setMonthStart] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const month = format(monthStart, "yyyy-MM");
  const monthLabel = format(monthStart, "MMMM yyyy");
  const isCurrent = month === format(new Date(), "yyyy-MM");
  const data = useQuery(api.infectionControl.monthly, { locationId, month });
  const maxType = Math.max(1, ...(data?.summary.byType.map((r) => r.residents + r.staff) ?? []));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="icon" onClick={() => setMonthStart((m) => addMonths(m, -1))} className="cursor-pointer" aria-label="Previous month">
          <ChevronLeft className="w-4 h-4" />
        </Button>
        <p className="min-w-36 text-center font-semibold">{monthLabel}</p>
        <Button variant="ghost" size="icon" disabled={isCurrent} onClick={() => setMonthStart((m) => addMonths(m, 1))} className="cursor-pointer" aria-label="Next month">
          <ChevronRight className="w-4 h-4" />
        </Button>
        <Button
          size="sm"
          variant="secondary"
          className="ml-auto cursor-pointer"
          disabled={!data}
          onClick={() => data && runPdf(() => printMonthlyReport(monthLabel, data))}
        >
          <Download className="w-4 h-4" />Download PDF
        </Button>
      </div>

      {data === undefined ? (
        <div className="grid gap-3 grid-cols-2 md:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}</div>
      ) : data === null ? (
        <p className="text-sm text-muted-foreground">You don't have access to this community's report.</p>
      ) : (
        <>
          <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
            <Stat label="Total cases" value={data.summary.total} />
            <Stat label="Rate per 100 residents" value={data.summary.ratePer100 ?? "–"} />
            <Stat label="Residents / staff" value={`${data.summary.residents} / ${data.summary.staff}`} />
            <Stat label="Census" value={data.census} />
            <Stat label="On antibiotics" value={data.summary.onAntibiotics} />
            <Stat label="Isolated" value={data.summary.isolated} />
            <Stat label="Hospitalized" value={data.summary.hospitalized} />
            <Stat label="Still active" value={data.summary.stillActive} />
          </div>

          {data.summary.total === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon"><FileBarChart /></EmptyMedia>
                <EmptyTitle>No infections in {monthLabel}</EmptyTitle>
                <EmptyDescription>A zero month is still worth sharing with the quality committee.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="grid gap-4 lg:grid-cols-[1fr_2fr]">
              <div className="rounded-xl border bg-card p-4 space-y-3">
                <p className="text-sm font-semibold">By type</p>
                {data.summary.byType.map((r) => {
                  const total = r.residents + r.staff;
                  return (
                    <div key={r.infectionType} className="space-y-1">
                      <div className="flex justify-between gap-2 text-sm">
                        <span className="truncate">{INFECTION_LABELS[r.infectionType]}</span>
                        <span className="tabular-nums text-muted-foreground">{total}{r.staff ? ` (${r.staff} staff)` : ""}</span>
                      </div>
                      <div className="h-2 rounded-full bg-muted overflow-hidden">
                        <div className="h-full rounded-full bg-primary" style={{ width: `${(total / maxType) * 100}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="rounded-xl border bg-card divide-y overflow-hidden">
                {data.cases.map((c) => (
                  <div key={c._id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-2.5 text-sm">
                    <span className="w-24 shrink-0 text-xs text-muted-foreground">{dayText(c.onsetDate)}</span>
                    <span className="font-medium">{c.personName}{c.personType === "staff" && <span className="font-normal text-muted-foreground"> (staff)</span>}</span>
                    <span className="text-muted-foreground">{INFECTION_LABELS[c.infectionType]}</span>
                    <span className="ml-auto text-xs text-muted-foreground">
                      {c.status === "resolved" ? "Resolved" : "Active"}{c.antibiotic ? " · Antibiotic" : ""}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
