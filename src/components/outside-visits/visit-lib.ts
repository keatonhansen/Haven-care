import { format } from "date-fns";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api.js";

export type Visit = NonNullable<FunctionReturnType<typeof api.outsideVisits.range>>["visits"][number];

/** A local date and HH:mm time as an ISO 8601 UTC instant. */
export const toIso = (day: string, time: string) => new Date(`${day}T${time}:00`).toISOString();

export const localDay = (iso: string) => format(new Date(iso), "yyyy-MM-dd");
export const localTime = (iso: string) => format(new Date(iso), "HH:mm");
export const timeLabel = (iso: string) => format(new Date(iso), "h:mm a");

export const RIDE_STATUS_LABELS: Record<NonNullable<Visit["ride"]>["status"], string> = {
  scheduled: "Ride booked",
  en_route: "Driver on the way",
  arrived: "At the appointment",
  returned: "Back home",
  cancelled: "Ride cancelled",
};

/** Wheelchair, walker or scooter users default to the wheelchair van. */
export const needsVan = (mobilityAids: string | null) => !!mobilityAids && /wheel ?chair|scooter|w\/c/i.test(mobilityAids);
