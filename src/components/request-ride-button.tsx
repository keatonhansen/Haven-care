import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { format } from "date-fns";
import { toast } from "sonner";
import { Bus, CheckCircle2 } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { useFeatures } from "@/hooks/use-features.ts";

type Props = { appointmentId: Id<"appointments">; hasResident: boolean };

/** One-click ride request shown on an appointment; shows the booked ride once requested. */
export default function RequestRideButton({ appointmentId, hasResident }: Props) {
  const ridesOn = useFeatures().isOn("transportation");
  const ride = useQuery(api.rides.forAppointment, ridesOn ? { appointmentId } : "skip");
  const request = useMutation(api.rides.requestFromAppointment);
  const [busy, setBusy] = useState(false);

  if (!ridesOn || !hasResident || ride === undefined) return null;

  if (ride) {
    return (
      <div className="flex items-center gap-2 text-sm rounded-md border px-3 py-2 bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30">
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        <span className="flex-1">Ride booked, pickup {format(new Date(ride.pickupTime), "h:mm a")}</span>
        <Link to="/transportation" className="underline font-medium">View</Link>
      </div>
    );
  }

  const handleRequest = async () => {
    setBusy(true);
    try {
      await request({ appointmentId });
      toast.success("Ride requested. Pickup is set 30 minutes before the appointment.");
    } catch (err) {
      toast.error(err instanceof ConvexError ? (err.data as { message: string }).message : "Couldn't request a ride");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button size="sm" variant="secondary" onClick={handleRequest} disabled={busy} className="cursor-pointer">
      {busy ? <Spinner /> : <Bus className="w-4 h-4 mr-1.5" />}
      Request ride
    </Button>
  );
}
