import type { ReqStatus, StaffEvaluation } from "@/convex/trainingLogic.ts";
import { cn } from "@/lib/utils.ts";
import StatusBadge from "./status-badge.tsx";
import { STATUS_META, dateLabel } from "../_lib/status.ts";

const DOT: Record<ReqStatus, string> = {
  complete: "bg-emerald-500", due_soon: "bg-amber-500", not_yet_due: "bg-sky-500",
  overdue: "bg-red-500", missing: "bg-red-500", not_applicable: "bg-muted-foreground/40",
};

/** Requirement list plus the competency and in-service grids for one person. */
export default function RequirementList({ evaluation }: { evaluation: StaffEvaluation }) {
  return (
    <div className="space-y-5">
      <div className="rounded-xl border divide-y bg-card">
        {evaluation.requirements.map((r) => (
          <div key={r.key} className="flex items-start gap-3 px-4 py-3">
            <div className="flex-1 min-w-0">
              <p className="font-medium text-sm">{r.label}</p>
              <p className="text-xs text-muted-foreground">{r.detail}{r.dueDate && r.status !== "not_applicable" ? ` · next due ${dateLabel(r.dueDate)}` : ""}</p>
              <p className="text-[11px] text-muted-foreground pt-0.5">{r.rule}</p>
            </div>
            <StatusBadge status={r.status} />
          </div>
        ))}
      </div>
      {[
        { title: "Core competencies (on hire and every year)", items: evaluation.competencies },
        { title: "Annual in-service subjects", items: evaluation.topics },
      ].map((group) => (
        <div key={group.title} className="space-y-2">
          <h3 className="text-sm font-semibold">{group.title}</h3>
          <div className="grid sm:grid-cols-2 gap-1.5">
            {group.items.map((i) => (
              <div key={i.key} className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2">
                <span className={cn("w-2 h-2 rounded-full shrink-0", DOT[i.status])} />
                <span className="flex-1 min-w-0 text-sm truncate" title={i.label}>{i.label}</span>
                <span className="text-xs text-muted-foreground shrink-0">{i.lastDate ? dateLabel(i.lastDate) : STATUS_META[i.status].label}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
