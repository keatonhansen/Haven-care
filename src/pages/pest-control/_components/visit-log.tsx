import { useState } from "react";
import type { ReactNode } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { Bug, Trash2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { ACTIVITY_LABEL } from "@/convex/pestControlLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { ACTIVITY_STYLE, displayDate } from "../_lib/pest.ts";

const STEP = 25;

export default function VisitLog({ locationId, onLog }: { locationId: Id<"locations">; onLog: () => void }) {
  const [limit, setLimit] = useState(STEP);
  const visits = useQuery(api.pestControl.listVisits, { locationId, limit });
  const remove = useMutation(api.pestControl.deleteVisit);
  const { confirm, ConfirmDialog } = useConfirm();

  if (visits === undefined) return <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}</div>;
  if (!visits || visits.length === 0) {
    return (
      <Empty className="border rounded-xl">
        <EmptyHeader>
          <EmptyMedia variant="icon"><Bug /></EmptyMedia>
          <EmptyTitle>No visits logged yet</EmptyTitle>
          <EmptyDescription>Log each service or inspection to keep the program documented.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent><Button size="sm" onClick={onLog} className="cursor-pointer">Log a visit</Button></EmptyContent>
      </Empty>
    );
  }

  const onDelete = async (id: Id<"pest_visits">, day: string) => {
    if (!(await confirm({ title: "Remove this visit?", description: `The visit from ${displayDate(day)} will be removed from the record.`, confirmLabel: "Remove", destructive: true }))) return;
    try {
      await remove({ id });
      toast.success("Visit removed");
    } catch (err) {
      toast.error(errorText(err, "Couldn't remove the visit"));
    }
  };

  return (
    <div className="space-y-2">
      {ConfirmDialog}
      {visits.map((v) => (
        <div key={v._id} className="rounded-xl border bg-card p-3 sm:p-4">
          <div className="flex flex-wrap items-start gap-2">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium">{displayDate(v.serviceDate)} · {v.providerName}</p>
              <p className="text-xs text-muted-foreground">{v.areas.join(", ")}</p>
            </div>
            <Badge className={cn("shrink-0", ACTIVITY_STYLE[v.activity])}>{ACTIVITY_LABEL[v.activity]}</Badge>
            {v.canDelete && (
              <Button size="icon" variant="ghost" className="h-7 w-7 cursor-pointer" aria-label="Remove visit" onClick={() => onDelete(v._id, v.serviceDate)}>
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            )}
          </div>
          {(v.pests.length > 0 || v.findings || v.treatment || v.followUp) && (
            <dl className="mt-2 grid gap-1.5 text-xs sm:grid-cols-2">
              {v.pests.length > 0 && <Field label="Pests">{v.pests.join(", ")}</Field>}
              {v.findings && <Field label="Findings">{v.findings}</Field>}
              {v.treatment && <Field label="Treatment">{v.treatment}</Field>}
              {v.followUp && <Field label="Follow-up" highlight>{v.followUp}</Field>}
            </dl>
          )}
          <p className="mt-2 text-[11px] text-muted-foreground">Logged by {v.loggedByName}</p>
        </div>
      ))}
      {visits.length >= limit && (
        <div className="flex justify-center"><Button size="sm" variant="secondary" onClick={() => setLimit((l) => l + STEP)} className="cursor-pointer">Show more</Button></div>
      )}
    </div>
  );
}

function Field({ label, children, highlight }: { label: string; children: ReactNode; highlight?: boolean }) {
  return (
    <div className={cn("min-w-0", highlight && "rounded-md bg-amber-50 px-2 py-1 text-amber-900")}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}
