import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { LOG_LABEL } from "@/convex/vehiclesLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { cn } from "@/lib/utils.ts";
import { LEVEL_STYLE, displayDate } from "@/lib/day.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

const STEP = 10;

export default function VehicleHistory({ vehicleId }: { vehicleId: Id<"vehicles"> }) {
  const [limit, setLimit] = useState(STEP);
  const logs = useQuery(api.vehicles.vehicleLogs, { vehicleId, limit });
  const remove = useMutation(api.vehicles.deleteLog);
  const { confirm, ConfirmDialog } = useConfirm();

  if (logs === undefined) return <div className="space-y-1.5">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>;
  if (!logs || logs.length === 0) return <p className="text-xs text-muted-foreground py-2">Nothing logged yet.</p>;

  const onDelete = async (id: Id<"vehicle_logs">, label: string) => {
    if (!(await confirm({ title: "Remove this entry?", description: `${label} will be removed from the record.`, confirmLabel: "Remove", destructive: true }))) return;
    try {
      await remove({ id });
      toast.success("Entry removed");
    } catch (err) {
      toast.error(errorText(err, "Couldn't remove the entry"));
    }
  };

  return (
    <div className="divide-y">
      {ConfirmDialog}
      {logs.map((l) => {
        const label = `${LOG_LABEL[l.kind]} on ${displayDate(l.date)}`;
        return (
          <div key={l._id} className="flex items-start gap-2 py-2 text-xs">
            <div className="flex-1 min-w-0 space-y-0.5">
              <p className="font-medium">
                {displayDate(l.date)} · {LOG_LABEL[l.kind]}
                {l.mileage !== undefined && <span className="text-muted-foreground font-normal"> · {l.mileage.toLocaleString()} mi</span>}
              </p>
              {l.notes && <p className="text-muted-foreground break-words">{l.notes}</p>}
              {(l.nextDueDate || l.nextDueMiles !== undefined) && (
                <p className="text-muted-foreground">
                  Next due {[l.nextDueDate && displayDate(l.nextDueDate), l.nextDueMiles !== undefined && `${l.nextDueMiles.toLocaleString()} mi`].filter(Boolean).join(" or ")}
                </p>
              )}
              <p className="text-[11px] text-muted-foreground">{l.loggedByName}</p>
            </div>
            {l.kind === "inspection" && (
              <Badge className={cn("shrink-0", l.passed === false ? LEVEL_STYLE.bad : LEVEL_STYLE.ok)}>{l.passed === false ? "Problem" : "Passed"}</Badge>
            )}
            {l.canDelete && (
              <Button size="icon" variant="ghost" className="h-6 w-6 cursor-pointer" aria-label="Remove entry" onClick={() => onDelete(l._id, label)}>
                <Trash2 className="w-3 h-3" />
              </Button>
            )}
          </div>
        );
      })}
      {logs.length >= limit && (
        <div className="pt-2 flex justify-center"><Button size="sm" variant="ghost" onClick={() => setLimit((n) => n + STEP)} className="cursor-pointer">Show more</Button></div>
      )}
    </div>
  );
}
