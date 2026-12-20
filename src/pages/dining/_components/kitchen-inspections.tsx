import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { CalendarClock, CheckCircle2, ClipboardCheck, FileText, Plus, TriangleAlert } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { RESULT_LABELS, type DueState, type KitchenType } from "@/convex/kitchenInspectionLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { cn } from "@/lib/utils.ts";
import { dayLabel, errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import KitchenInspectionDialog from "./kitchen-inspection-dialog.tsx";

const STATE: Record<DueState, { text: string; tone: string }> = {
  never: { text: "None on file", tone: "border-amber-300/70 bg-amber-50/60 dark:bg-amber-950/20 dark:border-amber-800/60" },
  overdue: { text: "Overdue", tone: "border-red-300/70 bg-red-50/60 dark:bg-red-950/20 dark:border-red-800/60" },
  due_soon: { text: "Due soon", tone: "border-amber-300/70 bg-amber-50/60 dark:bg-amber-950/20 dark:border-amber-800/60" },
  ok: { text: "Up to date", tone: "bg-card" },
};

function FixRow({ f, canEdit }: { f: { inspectionId: Id<"kitchen_inspections">; index: number; text: string; critical: boolean; date: string; label: string }; canEdit: boolean }) {
  const correct = useMutation(api.kitchenInspections.correctFinding);
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);
  const save = async () => {
    try {
      await correct({ id: f.inspectionId, index: f.index, note, date: todayLocal() });
      toast.success("Marked corrected");
    } catch (err) {
      toast.error(errorText(err, "Couldn't save"));
    }
  };
  return (
    <div className="p-3 space-y-2">
      <div className="flex flex-wrap items-start gap-2">
        <div className="flex-1 min-w-48">
          <p className="text-sm">{f.critical && <span className="mr-1.5 text-xs font-semibold text-destructive">CRITICAL</span>}{f.text}</p>
          <p className="text-xs text-muted-foreground">{f.label} · {dayLabel(f.date)}</p>
        </div>
        {canEdit && !open && <Button size="sm" variant="ghost" className="h-7 cursor-pointer" onClick={() => setOpen(true)}><CheckCircle2 className="w-4 h-4" />Corrected</Button>}
      </div>
      {open && (
        <div className="flex gap-2">
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What was done, e.g. Thermostat replaced, holding 38°F" className="h-8 text-sm" />
          <Button size="sm" className="h-8 cursor-pointer" disabled={!note.trim()} onClick={save}>Save</Button>
        </div>
      )}
    </div>
  );
}

/** Health department, hood, Ansul, dietitian and grease trap: what's due and what still needs fixing. */
export default function KitchenInspections({ locationId }: { locationId: Id<"locations"> | undefined }) {
  const data = useQuery(api.kitchenInspections.overview, { locationId, today: todayLocal() });
  const [adding, setAdding] = useState<KitchenType | null>(null);

  if (data === undefined) return <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-28" />)}</div>;
  if (data === null) return null;
  if (!data.canView) return <p className="text-sm text-muted-foreground">You don't have access to kitchen inspections.</p>;
  if (!data.locationId) return <p className="text-sm text-muted-foreground">Pick a community to see its kitchen inspections.</p>;
  const locId = data.locationId;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex-1 text-sm text-muted-foreground">Keep every kitchen inspection, cleaning certificate and dietitian visit on file, and fix findings before the next survey.</p>
        {data.canEdit && <Button size="sm" onClick={() => setAdding("health_department")} className="cursor-pointer"><Plus className="w-4 h-4" />Record inspection</Button>}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {data.types.map((t) => (
          <div key={t.key} className={cn("rounded-xl border p-3 space-y-1.5", STATE[t.state].tone)}>
            <div className="flex items-start gap-2">
              <p className="flex-1 text-sm font-medium">{t.label}</p>
              <span className={cn("text-xs font-medium", t.state === "overdue" ? "text-destructive" : t.state === "ok" ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400")}>
                {STATE[t.state].text}
              </span>
            </div>
            <p className="text-xs text-muted-foreground flex items-center gap-1">
              <CalendarClock className="w-3.5 h-3.5" />
              {t.nextDue ? `Next due ${dayLabel(t.nextDue)}` : `Every ${t.days >= 365 ? "year" : `${Math.round(t.days / 30)} months`}`}
            </p>
            {t.lastDate && <p className="text-xs text-muted-foreground">Last: {dayLabel(t.lastDate)} · {t.lastResult && RESULT_LABELS[t.lastResult]}</p>}
            {data.canEdit && <Button size="sm" variant="ghost" className="h-7 -ml-2 cursor-pointer" onClick={() => setAdding(t.key)}>Record</Button>}
          </div>
        ))}
      </div>

      {data.openFindings.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold flex items-center gap-1.5 text-destructive"><TriangleAlert className="w-4 h-4" />Findings to correct ({data.openFindings.length})</h3>
          <div className="rounded-xl border divide-y">
            {data.openFindings.map((f) => <FixRow key={`${f.inspectionId}-${f.index}`} f={f} canEdit={data.canEdit} />)}
          </div>
        </section>
      )}

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">History</h3>
        {data.history.length === 0 ? (
          <Empty className="border rounded-xl">
            <EmptyHeader>
              <EmptyMedia variant="icon"><ClipboardCheck /></EmptyMedia>
              <EmptyTitle>No kitchen inspections yet</EmptyTitle>
              <EmptyDescription>Start with your last health department report and hood cleaning certificate.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="rounded-xl border divide-y">
            {data.history.map((h) => (
              <div key={h._id} className="p-3 flex flex-wrap items-center gap-2">
                <div className="flex-1 min-w-48">
                  <p className="text-sm font-medium">{h.label}</p>
                  <p className="text-xs text-muted-foreground">
                    {dayLabel(h.date)}{h.inspector && ` · ${h.inspector}`}{h.score !== null && ` · Score ${h.score}`} · by {h.recordedByName}
                  </p>
                </div>
                {h.certificateUrl && (
                  <a href={h.certificateUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary hover:underline cursor-pointer">
                    <FileText className="w-3.5 h-3.5" />Report
                  </a>
                )}
                <span className={cn("text-xs font-medium", h.result === "fail" ? "text-destructive" : h.result === "pass" ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400")}>
                  {RESULT_LABELS[h.result]}{h.openFindings > 0 && ` · ${h.openFindings} open`}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
      {adding && <KitchenInspectionDialog locationId={locId} initialType={adding} onClose={() => setAdding(null)} />}
    </div>
  );
}
