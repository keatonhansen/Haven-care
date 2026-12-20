import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { HeartPulse, Plus, Printer, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { KIND_LABELS } from "@/convex/trainingLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import HealthEvalDialog from "./health-eval-dialog.tsx";
import RequirementList from "./requirement-list.tsx";
import StatusBadge from "./status-badge.tsx";
import { dateLabel, roleLabel } from "../_lib/status.ts";
import { printTrainingRecords } from "../_lib/print.ts";
import { runPdf } from "@/lib/pdf.ts";

export default function StaffRecordSheet({ userId, onClose, onRecord }: {
  userId: Id<"users">; onClose: () => void; onRecord?: (userId: Id<"users">) => void;
}) {
  const data = useQuery(api.training.staffRecord, { userId, today: todayLocal() });
  const signSup = useMutation(api.training.signAsSupervisor);
  const [healthOpen, setHealthOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const unsignedSup = data?.entries.filter((e) => e.attendeeId && !e.supervisorSignedAt) ?? [];

  const signAll = async () => {
    setBusy(true);
    try {
      const { signed } = await signSup({ attendeeIds: unsignedSup.flatMap((e) => (e.attendeeId ? [e.attendeeId] : [])) });
      toast.success(`Signed ${signed} record${signed === 1 ? "" : "s"}`);
    } catch (err) {
      toast.error(errorText(err, "Couldn't sign"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full sm:max-w-xl overflow-y-auto">
        {data === undefined ? (
          <div className="p-4 space-y-3"><Skeleton className="h-8 w-48" /><Skeleton className="h-64 w-full" /></div>
        ) : data === null ? (
          <SheetHeader><SheetTitle>Record unavailable</SheetTitle><SheetDescription>You don't have access to this staff record.</SheetDescription></SheetHeader>
        ) : (
          <>
            <SheetHeader>
              <SheetTitle className="flex items-center gap-2">{data.staff.name}<StatusBadge status={data.evaluation.status} /></SheetTitle>
              <SheetDescription>
                {data.staff.title ?? roleLabel(data.staff.role)} · hired {dateLabel(data.staff.hireDate)}
              </SheetDescription>
            </SheetHeader>
            <div className="px-4 pb-6 space-y-5">
              <div className="flex flex-wrap gap-2">
                {data.canManage && onRecord && (
                  <Button size="sm" onClick={() => onRecord(data.staff._id)} className="cursor-pointer"><Plus className="w-4 h-4" />Record training</Button>
                )}
                <Button size="sm" variant="secondary" onClick={() => setHealthOpen(true)} className="cursor-pointer">
                  <HeartPulse className="w-4 h-4" />{data.healthEval ? "Health evaluation" : "Add health evaluation"}
                </Button>
                <Button size="sm" variant="secondary" className="cursor-pointer"
                  onClick={() => runPdf(() => printTrainingRecords({ name: data.staff.name, discipline: data.staff.title ?? roleLabel(data.staff.role), hireDate: data.staff.hireDate }, data.entries))}>
                  <Printer className="w-4 h-4" />Print state forms
                </Button>
              </div>

              {data.canManage && unsignedSup.length > 0 && (
                <div className="flex items-center gap-3 rounded-lg border border-amber-300/60 bg-amber-50 dark:bg-amber-900/20 px-3 py-2.5">
                  <ShieldCheck className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0" />
                  <p className="flex-1 text-sm">{unsignedSup.length} line{unsignedSup.length === 1 ? "" : "s"} need a supervisor signature</p>
                  <Button size="sm" onClick={signAll} disabled={busy} className="cursor-pointer">{busy && <Spinner />}Sign all</Button>
                </div>
              )}

              <RequirementList evaluation={data.evaluation} />

              <div className="space-y-2">
                <h3 className="text-sm font-semibold">Training history</h3>
                {data.entries.length === 0 ? (
                  <p className="text-sm text-muted-foreground rounded-lg border border-dashed px-3 py-4 text-center">No training on file yet.</p>
                ) : (
                  <div className="rounded-xl border divide-y bg-card">
                    {data.entries.map((e) => (
                      <div key={e.id} className="px-3 py-2.5 text-sm">
                        <div className="flex items-start gap-2">
                          <div className="flex-1 min-w-0">
                            <p className="font-medium truncate">{e.title}</p>
                            <p className="text-xs text-muted-foreground">
                              {dateLabel(e.date)} · {KIND_LABELS[e.kind]}{e.hours ? ` · ${e.hours} hr` : ""}{e.trainerName ? ` · ${e.trainerName}` : ""}
                            </p>
                          </div>
                          {e.legacy && <Badge variant="secondary" className="text-[10px]">Checklist</Badge>}
                        </div>
                        {!e.legacy && (
                          <div className="flex flex-wrap gap-x-4 gap-y-0.5 pt-1 text-xs">
                            <span className={e.employeeSignedAt ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}>
                              Employee: {e.employeeSignature ?? "not signed"}
                            </span>
                            <span className={e.supervisorSignedAt ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}>
                              Supervisor: {e.supervisorName ?? "not signed"}
                            </span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <p className="text-xs text-muted-foreground">Personnel training records are kept for at least 4 years (R432-270-20).</p>
            </div>
            {healthOpen && (
              <HealthEvalDialog userId={data.staff._id} staffName={data.staff.name} existing={data.healthEval} onClose={() => setHealthOpen(false)} />
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
