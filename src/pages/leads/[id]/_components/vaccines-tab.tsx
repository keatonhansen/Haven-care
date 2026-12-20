import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { ExternalLink, Plus, ShieldAlert, Syringe, Trash2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { TRACKED, TRACKED_LABELS, doseProblem, statusesFor } from "@/convex/residentVaccineLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import DoseEditor from "@/components/vaccines/dose-editor.tsx";
import { blankDose, toDoseInput, type DoseLine } from "@/lib/vaccine-doses.ts";
import VaccineStatusPill from "@/components/vaccines/vaccine-status-pill.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { displayDate, localToday } from "@/lib/day.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

function AddDialog({ leadId, onClose }: { leadId: Id<"leads">; onClose: () => void }) {
  const add = useMutation(api.residentVaccines.add);
  const today = localToday();
  const [lines, setLines] = useState<DoseLine[]>([blankDose("flu", today)]);
  const [busy, setBusy] = useState(false);
  const problem = lines.length === 0 ? "Add at least one vaccine or test" : lines.map((l) => doseProblem(l, today)).find(Boolean) ?? null;

  const submit = async () => {
    setBusy(true);
    try {
      const res = await add({ leadId, doses: lines.map(toDoseInput) });
      toast.success(res.added === 0 ? "Those are already on the record" : `Added ${res.added} record${res.added === 1 ? "" : "s"}`);
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader><DialogTitle>Add vaccines or TB tests</DialogTitle></DialogHeader>
        <DoseEditor lines={lines} onChange={setLines} />
        <DialogFooter className="gap-2 sm:items-center">
          {problem && <p className="text-xs text-muted-foreground sm:mr-auto">{problem}</p>}
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={submit} disabled={busy || !!problem} className="cursor-pointer">{busy && <Spinner />}Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A resident's flu, COVID, pneumonia and TB status, plus every dose on file. */
export default function VaccinesTab({ leadId }: { leadId: Id<"leads"> }) {
  const data = useQuery(api.residentVaccines.forResident, { leadId });
  const remove = useMutation(api.residentVaccines.remove);
  const { confirm, ConfirmDialog } = useConfirm();
  const [adding, setAdding] = useState(false);

  if (data === undefined) return <div className="space-y-3"><Skeleton className="h-24 w-full" /><Skeleton className="h-48 w-full" /></div>;
  if (data === null) {
    return (
      <Empty className="rounded-xl border border-dashed">
        <EmptyHeader>
          <EmptyMedia variant="icon"><ShieldAlert /></EmptyMedia>
          <EmptyTitle>Vaccine records are limited</EmptyTitle>
          <EmptyDescription>Administrators, nursing, clinical staff and med techs can view immunizations.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const statuses = statusesFor(data.raw, localToday());
  const onRemove = async (id: Id<"resident_vaccines">, label: string, date: string) => {
    if (!(await confirm({ title: `Remove ${label} from ${displayDate(date)}?`, destructive: true, confirmLabel: "Remove" }))) return;
    try { await remove({ id }); } catch (err) { toast.error(errorText(err, "Couldn't remove")); }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {TRACKED.map((g) => {
          const s = statuses[g];
          return (
            <div key={g} className="rounded-xl border bg-card p-3 space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">{TRACKED_LABELS[g]}</p>
              <VaccineStatusPill info={s} />
              <p className="text-xs text-muted-foreground">{s.last ? `${s.last.declined ? "Declined" : "Last"} ${displayDate(s.last.date)}` : "Nothing on file"}</p>
            </div>
          );
        })}
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
          <CardTitle className="flex items-center gap-2 text-base"><Syringe className="size-4 text-primary" />Vaccine history</CardTitle>
          <Button size="sm" onClick={() => setAdding(true)} className="cursor-pointer"><Plus />Add</Button>
        </CardHeader>
        <CardContent>
          {data.doses.length === 0 ? (
            <p className="text-sm text-muted-foreground">No vaccines on file. Add them here, or scan the resident's vaccine card into the Scan Inbox.</p>
          ) : (
            <div className="divide-y">
              {data.doses.map((d) => (
                <div key={d._id} className="flex items-center gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">
                      {d.label}
                      {d.declined && <span className="ml-2 text-xs font-normal text-muted-foreground">Declined</span>}
                      {d.result && <span className={d.result === "positive" ? "ml-2 text-xs font-medium text-destructive" : "ml-2 text-xs font-normal text-muted-foreground"}>{d.result === "positive" ? "Positive" : "Negative"}</span>}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {[displayDate(d.date), d.product, `added by ${d.addedByName}`].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  {d.scanUrl && (
                    <a href={d.scanUrl} target="_blank" rel="noopener noreferrer" className="flex shrink-0 cursor-pointer items-center gap-1 text-xs text-primary hover:underline">
                      Scan<ExternalLink className="size-3" />
                    </a>
                  )}
                  <Button size="icon" variant="ghost" onClick={() => void onRemove(d._id, d.label, d.date)} className="size-8 shrink-0 cursor-pointer text-muted-foreground hover:text-destructive" title="Remove">
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {adding && <AddDialog leadId={leadId} onClose={() => setAdding(false)} />}
      {ConfirmDialog}
    </div>
  );
}
