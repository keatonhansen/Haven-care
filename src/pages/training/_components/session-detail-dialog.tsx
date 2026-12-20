import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { FileText, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { CORE_COMPETENCIES, INSERVICE_TOPICS, KIND_LABELS, ORIENTATION_ITEMS } from "@/convex/trainingLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { dateLabel } from "../_lib/status.ts";

const ALL_ITEMS = [...ORIENTATION_ITEMS, ...INSERVICE_TOPICS, ...CORE_COMPETENCIES];
const labelOf = (k: string) => ALL_ITEMS.find((i) => i.key === k)?.label ?? k;

export default function SessionDetailDialog({ sessionId, onClose }: { sessionId: Id<"training_sessions">; onClose: () => void }) {
  const data = useQuery(api.training.sessionDetail, { sessionId });
  const signSup = useMutation(api.training.signAsSupervisor);
  const remove = useMutation(api.training.removeAttendee);
  const del = useMutation(api.training.deleteSession);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reason, setReason] = useState("");

  const run = async (fn: () => Promise<unknown>, ok: string, fallback: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      return true;
    } catch (err) {
      toast.error(errorText(err, fallback));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const unsigned = data?.attendees.filter((a) => !a.supervisorSignedAt && a.userId !== data.selfId) ?? [];

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        {data === undefined ? (
          <div className="space-y-3"><Skeleton className="h-6 w-48" /><Skeleton className="h-40 w-full" /></div>
        ) : data === null ? (
          <DialogHeader><DialogTitle>Session not found</DialogTitle><DialogDescription>It may have been removed.</DialogDescription></DialogHeader>
        ) : deleting ? (
          <>
            <DialogHeader>
              <DialogTitle>Remove this training record?</DialogTitle>
              <DialogDescription>It comes off every attendee's record. The removal and your reason are kept in the audit log.</DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="del-reason">Reason</Label>
              <Input id="del-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Entered twice by mistake" />
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setDeleting(false)} className="cursor-pointer">Back</Button>
              <Button variant="destructive" disabled={busy || !reason.trim()} className="cursor-pointer"
                onClick={async () => { if (await run(() => del({ sessionId, reason }), "Training record removed", "Couldn't remove")) onClose(); }}>
                {busy && <Spinner />}Remove
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{data.session.title}</DialogTitle>
              <DialogDescription>
                {KIND_LABELS[data.session.kind]} · {dateLabel(data.session.date)}{data.session.hours ? ` · ${data.session.hours} hr` : ""} · led by {data.session.trainerName}
              </DialogDescription>
            </DialogHeader>
            {[...data.session.orientationItems, ...data.session.topics, ...data.session.competencies].length > 0 && (
              <div className="flex flex-wrap gap-1">
                {[...data.session.orientationItems, ...data.session.topics, ...data.session.competencies].map((k) => (
                  <Badge key={k} variant="secondary" className="text-[11px] font-normal">{labelOf(k)}</Badge>
                ))}
              </div>
            )}
            {data.session.notes && <p className="text-sm text-muted-foreground">{data.session.notes}</p>}
            {data.sheetUrl && (
              <a href={data.sheetUrl} target="_blank" rel="noopener noreferrer" className="inline-flex w-fit cursor-pointer items-center gap-1.5 text-sm text-primary hover:underline">
                <FileText className="size-4" />View scanned sheet{data.session.fileName ? ` (${data.session.fileName})` : ""}
              </a>
            )}
            <div className="rounded-lg border divide-y">
              {data.attendees.map((a) => (
                <div key={a._id} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">{a.name}</p>
                    <p className="text-xs text-muted-foreground">
                      <span className={a.employeeSignedAt ? "" : "text-amber-700 dark:text-amber-400"}>{a.employeeSignedAt ? "Employee signed" : "Awaiting employee"}</span>
                      {" · "}
                      <span className={a.supervisorSignedAt ? "" : "text-amber-700 dark:text-amber-400"}>{a.supervisorSignedAt ? `Supervisor: ${a.supervisorName}` : "Awaiting supervisor"}</span>
                    </p>
                  </div>
                  <Button size="icon" variant="ghost" className="h-7 w-7 cursor-pointer" aria-label={`Remove ${a.name}`} disabled={busy}
                    onClick={() => run(() => remove({ attendeeId: a._id }), `${a.name} removed`, "Couldn't remove attendee")}>
                    <X className="w-4 h-4" />
                  </Button>
                </div>
              ))}
              {data.attendees.length === 0 && <p className="px-3 py-3 text-sm text-muted-foreground">No attendees left.</p>}
            </div>
            <DialogFooter className="gap-2 sm:justify-between">
              <Button variant="ghost" onClick={() => setDeleting(true)} className="text-destructive cursor-pointer"><Trash2 className="w-4 h-4" />Remove record</Button>
              {unsigned.length > 0 && (
                <Button disabled={busy} className="cursor-pointer"
                  onClick={() => run(() => signSup({ attendeeIds: unsigned.map((a) => a._id) }), "Signed as supervisor", "Couldn't sign")}>
                  {busy && <Spinner />}Sign {unsigned.length} as supervisor
                </Button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
