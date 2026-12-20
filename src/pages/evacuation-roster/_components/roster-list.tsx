import { AlertTriangle, DoorOpen, Pencil } from "lucide-react";
import { ASSISTANCE_LABELS, NEED_LABELS, type Need } from "@/convex/evacuationLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import CodeStatusBadge from "@/components/code-status-badge.tsx";
import { cn } from "@/lib/utils.ts";
import { ASSIST_STYLE, LEAVE_LABELS, floorLabel, groupByFloor, type RosterRow } from "../_lib/roster.ts";

type Props = { rows: RosterRow[]; canEdit: boolean; onEdit: (row: RosterRow) => void };

/** On-screen roster, one card per floor so staff can sweep floor by floor. */
export default function RosterList({ rows, canEdit, onEdit }: Props) {
  return (
    <div className="no-print space-y-5">
      {groupByFloor(rows).map((g) => (
        <section key={g.floor ?? "none"} className="rounded-xl border bg-card overflow-hidden">
          <header className="flex items-center justify-between px-4 py-2.5 bg-muted/50 border-b">
            <h2 className="font-semibold">{floorLabel(g.floor)}</h2>
            <span className="text-xs text-muted-foreground">{g.rows.length} resident{g.rows.length === 1 ? "" : "s"}</span>
          </header>
          <ul className="divide-y">
            {g.rows.map((r) => (
              <li key={r.leadId} className={cn("px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4", r.out && "opacity-60")}>
                <div className="w-16 shrink-0">
                  <p className="font-mono text-lg font-semibold leading-none">{r.unit ?? "—"}</p>
                  {r.wing && <p className="text-[11px] text-muted-foreground truncate">{r.wing}</p>}
                </div>
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold truncate">{r.name}</span>
                    <CodeStatusBadge status={r.codeStatus} />
                    {r.out && (
                      <Badge variant="secondary" className="gap-1"><DoorOpen className="w-3 h-3" />{LEAVE_LABELS[r.out.kind]}</Badge>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {r.assistance ? (
                      <span className={cn("rounded-md px-2 py-0.5 text-xs font-semibold", ASSIST_STYLE[r.assistance])}>
                        {ASSISTANCE_LABELS[r.assistance]}{r.assistanceSource === "drill" && " (from last drill)"}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold bg-destructive/10 text-destructive">
                        <AlertTriangle className="w-3 h-3" />Help level not set
                      </span>
                    )}
                    {r.needs.map((n) => (
                      <span key={n} className="rounded-md border px-2 py-0.5 text-xs">{NEED_LABELS[n as Need] ?? n}</span>
                    ))}
                  </div>
                  {(r.notes || (!r.needs.length && r.mobilityAids)) && (
                    <p className="text-xs text-muted-foreground">{r.notes ?? `Mobility aids: ${r.mobilityAids}`}</p>
                  )}
                </div>
                {canEdit && (
                  <Button size="sm" variant="ghost" onClick={() => onEdit(r)} className="cursor-pointer self-start sm:self-center">
                    <Pencil className="w-3.5 h-3.5" />Edit
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
