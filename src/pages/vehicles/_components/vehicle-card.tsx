import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { Accessibility, Bus, ChevronDown, ClipboardCheck, Pencil, Trash2, Wrench } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { VehicleRow } from "@/convex/vehicles.ts";
import { LOG_LABEL, inspectionStatus, serviceStatus, worst } from "@/convex/vehiclesLogic.ts";
import type { LogKind } from "@/convex/vehiclesLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { cn } from "@/lib/utils.ts";
import { plural } from "@/lib/plural.ts";
import { displayDate } from "@/lib/day.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { STATUS_STYLE } from "../_lib/vehicles.ts";
import VehicleHistory from "./vehicle-history.tsx";

const BORDER = { overdue: "border-l-red-500", soon: "border-l-amber-500", ok: "border-l-emerald-500" } as const;

type Props = { vehicle: VehicleRow; today: string; canEdit: boolean; onEdit: () => void; onLog: (kind: LogKind) => void };

export default function VehicleCard({ vehicle: v, today, canEdit, onEdit, onLog }: Props) {
  const retire = useMutation(api.vehicles.retireVehicle);
  const { confirm, ConfirmDialog } = useConfirm();
  const [open, setOpen] = useState(false);
  const inspection = inspectionStatus(v.lastInspection?.date ?? null, today);
  const failed = v.lastInspection?.passed === false;
  const service = serviceStatus(v.nextDue, v.currentMiles, today);
  const level = worst(inspection.level, service?.level ?? "ok", failed ? "overdue" : "ok");

  const onRetire = async () => {
    if (!(await confirm({ title: `Retire ${v.name}?`, description: "Its inspection and service history stays on record.", confirmLabel: "Retire", destructive: true }))) return;
    try {
      await retire({ id: v._id });
      toast.success("Vehicle retired");
    } catch (err) {
      toast.error(errorText(err, "Couldn't retire the vehicle"));
    }
  };

  return (
    <div className={cn("rounded-xl border border-l-4 bg-card p-4 space-y-3", BORDER[level])}>
      {ConfirmDialog}
      <div className="flex items-start gap-3">
        <div className="rounded-lg bg-primary/10 p-2 text-primary"><Bus className="w-4 h-4" /></div>
        <div className="flex-1 min-w-0">
          <p className="font-medium truncate">{v.name}</p>
          <p className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-2">
            {v.plate && <span>{v.plate}</span>}
            {v.seats && <span>{plural(v.seats, "seat")}</span>}
            {v.wheelchair && <span className="inline-flex items-center gap-0.5"><Accessibility className="w-3 h-3" />Wheelchair</span>}
            {v.currentMiles !== null && <span>{v.currentMiles.toLocaleString()} mi</span>}
          </p>
        </div>
        {canEdit && (
          <div className="flex gap-0.5 shrink-0">
            <Button size="icon" variant="ghost" className="h-7 w-7 cursor-pointer" aria-label="Edit vehicle" onClick={onEdit}><Pencil className="w-3.5 h-3.5" /></Button>
            <Button size="icon" variant="ghost" className="h-7 w-7 cursor-pointer text-destructive hover:text-destructive" aria-label="Retire vehicle" onClick={onRetire}><Trash2 className="w-3.5 h-3.5" /></Button>
          </div>
        )}
      </div>

      <div className="space-y-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge className={STATUS_STYLE[failed ? "overdue" : inspection.level]}>{failed ? "Last inspection found a problem" : inspection.text}</Badge>
          {service && <Badge className={STATUS_STYLE[service.level]}>{service.text}</Badge>}
        </div>
        {failed && v.lastInspection?.notes && <p className="text-muted-foreground break-words">{v.lastInspection.notes}</p>}
        <p className="text-muted-foreground">
          {v.lastService
            ? `Last service: ${LOG_LABEL[v.lastService.kind]} on ${displayDate(v.lastService.date)}${v.lastService.mileage !== null ? ` at ${v.lastService.mileage.toLocaleString()} mi` : ""}`
            : "No service logged yet"}
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" onClick={() => onLog("inspection")} className="cursor-pointer"><ClipboardCheck className="w-4 h-4" />Inspection</Button>
        <Button size="sm" variant="secondary" onClick={() => onLog("oil")} className="cursor-pointer"><Wrench className="w-4 h-4" />Service</Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="ml-auto cursor-pointer">
          History<ChevronDown className={cn("w-4 h-4 transition-transform", open && "rotate-180")} />
        </Button>
      </div>
      {open && <div className="border-t pt-1"><VehicleHistory vehicleId={v._id} /></div>}
    </div>
  );
}
