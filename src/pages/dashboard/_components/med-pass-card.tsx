import { Link } from "react-router-dom";
import { ArrowRight, Pill } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { StatusBadge } from "@/components/status-badge.tsx";
import { cn } from "@/lib/utils.ts";
import { STATUS_TONES } from "@/lib/status-tones.ts";
import type { PassSummary } from "@/convex/medPassLogic.ts";

/** Med Pass tile: what needs giving now. Red only when doses are past their window. */
export default function MedPassCard({ pass }: { pass: PassSummary }) {
  const overdue = pass.overdue > 0;
  const stats = [
    { label: "Due now", value: pass.dueNow, tone: pass.dueNow > 0 ? STATUS_TONES.warning.text : "text-foreground" },
    { label: "Overdue", value: pass.overdue, tone: overdue ? STATUS_TONES.critical.text : "text-foreground" },
    { label: "Given today", value: pass.given, tone: "text-foreground" },
  ];
  return (
    <Link to="/medications?show=due" className="block group">
      <Card
        className={cn(
          "h-full transition-all hover:shadow-md hover:-translate-y-0.5 cursor-pointer",
          overdue && STATUS_TONES.critical.border,
        )}
      >
        <CardContent className="pt-5 pb-4">
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="text-xs text-muted-foreground font-medium leading-snug">Med Pass</p>
              {overdue && <StatusBadge tone="critical">Overdue</StatusBadge>}
            </div>
            <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-muted">
              <Pill className="w-4.5 h-4.5 text-foreground" />
            </div>
          </div>
          {pass.scheduled === 0 ? (
            <p className="text-sm text-muted-foreground mt-1">No scheduled meds today</p>
          ) : (
            <div className="-mt-2 grid grid-cols-3 gap-2">
              {stats.map((s) => (
                <div key={s.label} className="min-w-0">
                  <p className={cn("text-2xl font-bold tabular-nums", s.tone)}>{s.value}</p>
                  <p className="text-[11px] text-muted-foreground leading-tight">{s.label}</p>
                </div>
              ))}
            </div>
          )}
          <div className="mt-3 flex items-center text-xs text-muted-foreground group-hover:text-primary transition-colors">
            <span>Open due and overdue</span>
            <ArrowRight className="w-3 h-3 ml-1 group-hover:translate-x-0.5 transition-transform" />
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}
