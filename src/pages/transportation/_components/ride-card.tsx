import { useState } from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { format } from "date-fns";
import { toast } from "sonner";
import { Accessibility, ArrowRight, Clock, MapPin, UserRound, Users, X } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { RideRow } from "@/convex/rides.ts";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { cn } from "@/lib/utils.ts";
import { NEXT_ACTION, PURPOSE_LABELS, STATUS_LABELS, STATUS_STYLES } from "../_lib/rides.ts";

const errorText = (err: unknown, fallback: string) =>
  err instanceof ConvexError ? (err.data as { message: string }).message : fallback;

const time = (iso?: string) => (iso ? format(new Date(iso), "h:mm a") : null);

export default function RideCard({ ride }: { ride: RideRow }) {
  const advance = useMutation(api.rides.advanceStatus);
  const cancel = useMutation(api.rides.cancel);
  const { confirm, ConfirmDialog } = useConfirm();
  const [busy, setBusy] = useState(false);
  const nextAction = NEXT_ACTION[ride.status];
  const finished = ride.status === "returned" || ride.status === "cancelled";

  const handleAdvance = async () => {
    setBusy(true);
    try {
      await advance({ id: ride._id });
    } catch (err) {
      toast.error(errorText(err, "Couldn't update the ride"));
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    const ok = await confirm({
      title: "Cancel this ride?",
      description: `${ride.residentName}'s ride to ${ride.destination} will be removed from the run sheet.`,
      confirmLabel: "Cancel ride",
      cancelLabel: "Keep ride",
      destructive: true,
    });
    if (!ok) return;
    try {
      await cancel({ id: ride._id });
      toast.success("Ride cancelled");
    } catch (err) {
      toast.error(errorText(err, "Couldn't cancel the ride"));
    }
  };

  // Timeline of what has happened so far, shown under the details
  const stamps = [
    ride.checkedOutAt && `Out ${time(ride.checkedOutAt)}`,
    ride.arrivedAt && `Arrived ${time(ride.arrivedAt)}`,
    ride.returnedAt && `Back ${time(ride.returnedAt)}`,
  ].filter(Boolean);

  return (
    <Card className={cn("py-0 overflow-hidden", finished && "opacity-70")}>
      <CardContent className="p-0 flex flex-col sm:flex-row">
        {/* Pickup time column reads like a run sheet */}
        <div className="sm:w-28 shrink-0 bg-muted/50 px-4 py-3 flex sm:flex-col items-center sm:items-start sm:justify-center gap-2 sm:gap-0 border-b sm:border-b-0 sm:border-r">
          <span className="text-xl font-bold tabular-nums leading-tight">{time(ride.pickupTime)}</span>
          {ride.returnTime && (
            <span className="text-xs text-muted-foreground">back ~{time(ride.returnTime)}</span>
          )}
        </div>

        <div className="flex-1 min-w-0 px-4 py-3 space-y-2">
          <div className="flex items-start justify-between gap-2 flex-wrap">
            <div className="min-w-0">
              <p className="font-semibold break-words">{ride.residentName}</p>
              <p className="text-sm flex items-center gap-1.5 text-muted-foreground break-words">
                <MapPin className="w-3.5 h-3.5 shrink-0" />
                {ride.destination}
                {ride.destinationAddress && <span className="hidden sm:inline">· {ride.destinationAddress}</span>}
              </p>
            </div>
            <Badge className={cn("shrink-0", STATUS_STYLES[ride.status])}>{STATUS_LABELS[ride.status]}</Badge>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <Badge variant="secondary">{PURPOSE_LABELS[ride.purpose]}</Badge>
            {ride.wheelchairVan && (
              <Badge variant="secondary" className="gap-1"><Accessibility className="w-3 h-3" />Wheelchair van</Badge>
            )}
            {ride.escortNeeded && (
              <Badge variant="secondary" className="gap-1"><Users className="w-3 h-3" />Escort needed</Badge>
            )}
            <Badge variant="secondary" className="gap-1">
              <UserRound className="w-3 h-3" />{ride.driverName ?? "No driver yet"}
            </Badge>
          </div>

          {ride.destinationAddress && (
            <p className="text-xs text-muted-foreground sm:hidden break-words">{ride.destinationAddress}</p>
          )}
          {ride.notes && <p className="text-sm bg-muted/60 rounded-md px-2.5 py-1.5 break-words">{ride.notes}</p>}
          {stamps.length > 0 && (
            <p className="text-xs text-muted-foreground flex items-center gap-1.5">
              <Clock className="w-3 h-3" />{stamps.join(" · ")}
            </p>
          )}
        </div>

        {!finished && (
          <div className="flex sm:flex-col gap-2 px-4 pb-3 sm:py-3 sm:w-44 shrink-0 sm:justify-center">
            {nextAction && (
              <Button onClick={handleAdvance} disabled={busy} className="flex-1 sm:flex-none h-12 text-base cursor-pointer">
                {busy ? <Spinner /> : <ArrowRight className="w-4 h-4 mr-1" />}
                {nextAction}
              </Button>
            )}
            {ride.status === "scheduled" && (
              <Button variant="ghost" onClick={handleCancel} className="h-12 sm:h-9 cursor-pointer text-muted-foreground">
                <X className="w-4 h-4 mr-1" />Cancel
              </Button>
            )}
          </div>
        )}
      </CardContent>
      {ConfirmDialog}
    </Card>
  );
}
