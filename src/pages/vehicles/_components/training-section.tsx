import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { BadgeCheck, GraduationCap, Plus, Trash2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { trainingState } from "@/convex/vehiclesLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { cn } from "@/lib/utils.ts";
import { displayDate } from "@/lib/day.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { TRAINING_LABEL, TRAINING_STYLE } from "../_lib/vehicles.ts";
import TrainingDialog from "./training-dialog.tsx";

const STEP = 25;

type Props = { locationId: Id<"locations">; today: string; canEdit: boolean; canApprove: boolean };

export default function TrainingSection({ locationId, today, canEdit, canApprove }: Props) {
  const [limit, setLimit] = useState(STEP);
  const [adding, setAdding] = useState(false);
  const [approving, setApproving] = useState<Id<"driver_trainings"> | null>(null);
  const rows = useQuery(api.vehicles.trainings, { locationId, limit });
  const approve = useMutation(api.vehicles.approveTraining);
  const remove = useMutation(api.vehicles.deleteTraining);
  const { confirm, ConfirmDialog } = useConfirm();

  const onApprove = async (id: Id<"driver_trainings">) => {
    setApproving(id);
    try {
      await approve({ id });
      toast.success("Training approved");
    } catch (err) {
      toast.error(errorText(err, "Couldn't approve the training"));
    } finally {
      setApproving(null);
    }
  };

  const onDelete = async (id: Id<"driver_trainings">, name: string) => {
    if (!(await confirm({ title: "Remove this training?", description: `${name}'s training record will be removed.`, confirmLabel: "Remove", destructive: true }))) return;
    try {
      await remove({ id });
      toast.success("Training removed");
    } catch (err) {
      toast.error(errorText(err, "Couldn't remove the training"));
    }
  };

  const pending = rows?.filter((r) => trainingState(r, today) === "pending").length ?? 0;

  return (
    <section className="space-y-3">
      {ConfirmDialog}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1 min-w-0">
          <h2 className="text-base font-semibold">Driver training</h2>
          <p className="text-xs text-muted-foreground">Staff who drive residents need training approved by the Executive Director.</p>
        </div>
        {canEdit && <Button size="sm" onClick={() => setAdding(true)} className="cursor-pointer"><Plus className="w-4 h-4" />Log training</Button>}
      </div>

      {canApprove && pending > 0 && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {pending} training record{pending === 1 ? " is" : "s are"} waiting for your approval.
        </p>
      )}

      {rows === undefined ? (
        <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}</div>
      ) : !rows || rows.length === 0 ? (
        <Empty className="border rounded-xl">
          <EmptyHeader>
            <EmptyMedia variant="icon"><GraduationCap /></EmptyMedia>
            <EmptyTitle>No driver training yet</EmptyTitle>
            <EmptyDescription>{canEdit ? "Log training for each staff member who drives residents." : "Maintenance staff log driver training here."}</EmptyDescription>
          </EmptyHeader>
          {canEdit && <EmptyContent><Button size="sm" onClick={() => setAdding(true)} className="cursor-pointer">Log training</Button></EmptyContent>}
        </Empty>
      ) : (
        <div className="rounded-xl border bg-card divide-y">
          {rows.map((r) => {
            const state = trainingState(r, today);
            const canRemove = r.approvedAt ? canApprove : r.canDelete;
            return (
              <div key={r._id} className="flex flex-wrap items-start gap-2 p-3">
                <div className="flex-1 min-w-[12rem] space-y-0.5">
                  <p className="text-sm font-medium">{r.staffName} · {r.topic}</p>
                  <p className="text-xs text-muted-foreground">
                    {displayDate(r.date)}{r.expires && ` · Renew by ${displayDate(r.expires)}`}
                    {r.approvedByName && r.approvedAt && ` · Approved by ${r.approvedByName} on ${displayDate(r.approvedAt.slice(0, 10))}`}
                  </p>
                  {r.notes && <p className="text-xs text-muted-foreground break-words">{r.notes}</p>}
                </div>
                <Badge className={cn("shrink-0", TRAINING_STYLE[state])}>{TRAINING_LABEL[state]}</Badge>
                {canApprove && !r.approvedAt && (
                  <Button size="sm" variant="secondary" disabled={approving === r._id} onClick={() => onApprove(r._id)} className="h-7 cursor-pointer">
                    {approving === r._id ? <Spinner /> : <BadgeCheck className="w-3.5 h-3.5" />}Approve
                  </Button>
                )}
                {canRemove && (
                  <Button size="icon" variant="ghost" className="h-7 w-7 cursor-pointer" aria-label="Remove training" onClick={() => onDelete(r._id, r.staffName)}>
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                )}
              </div>
            );
          })}
          {rows.length >= limit && (
            <div className="p-2 flex justify-center"><Button size="sm" variant="ghost" onClick={() => setLimit((n) => n + STEP)} className="cursor-pointer">Show more</Button></div>
          )}
        </div>
      )}

      {adding && <TrainingDialog locationId={locationId} onClose={() => setAdding(false)} />}
    </section>
  );
}
