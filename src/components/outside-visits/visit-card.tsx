import { Link } from "react-router-dom";
import { format } from "date-fns";
import { Bus, CalendarClock, MapPin, Phone, User } from "lucide-react";
import { OUTSIDE_VISIT_LABELS, visitState } from "@/convex/outsideVisitLogic.ts";
import type { OutsideVisitType } from "@/convex/outsideVisitLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import RequestRideButton from "@/components/request-ride-button.tsx";
import { displayDate } from "@/lib/day.ts";
import { VISIT_STATE_LABELS, VISIT_STATE_STYLE, VISIT_TYPE_COLORS } from "@/lib/outside-visits.ts";
import { cn } from "@/lib/utils.ts";
import { RIDE_STATUS_LABELS, timeLabel } from "./visit-lib.ts";
import type { Visit } from "./visit-lib.ts";

type Props = {
  visit: Visit;
  nowIso: string;
  showResident?: boolean;
  onEdit: () => void;
  onOutcome: () => void;
};

/** One outside visit: when, where, the ride, and what to do next. */
export default function VisitCard({ visit, nowIso, showResident = true, onEdit, onOutcome }: Props) {
  const type = visit.type as OutsideVisitType;
  const state = visitState(visit.status, visit.endTime, nowIso);
  const open = visit.status === "scheduled";

  return (
    <div className="rounded-xl border bg-card p-3 sm:p-4 space-y-2.5">
      <div className="flex flex-wrap items-start gap-2">
        <Badge className={cn("border", VISIT_TYPE_COLORS[type])}>{OUTSIDE_VISIT_LABELS[type]}</Badge>
        <Badge className={VISIT_STATE_STYLE[state]}>{VISIT_STATE_LABELS[state]}</Badge>
        <span className="ml-auto text-sm font-medium tabular-nums">
          {format(new Date(visit.startTime), "EEE MMM d")} · {timeLabel(visit.startTime)}–{timeLabel(visit.endTime)}
        </span>
      </div>
      <div className="space-y-1 text-sm">
        {showResident && visit.leadId && (
          <Link to={`/leads/${visit.leadId}?tab=appointments`} className="flex items-center gap-1.5 font-semibold hover:underline">
            <User className="w-3.5 h-3.5 text-muted-foreground" />{visit.residentName}
            {visit.unitNumber && <span className="font-normal text-xs text-muted-foreground">Unit {visit.unitNumber}</span>}
          </Link>
        )}
        <p className="font-medium">{visit.providerName ?? visit.title}</p>
        {visit.reason && <p className="text-muted-foreground">{visit.reason}</p>}
        {visit.location && <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><MapPin className="w-3 h-3 shrink-0" />{visit.location}</p>}
        {visit.providerPhone && (
          <a href={`tel:${visit.providerPhone}`} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:underline w-fit"><Phone className="w-3 h-3" />{visit.providerPhone}</a>
        )}
        {visit.notes && <p className="text-xs text-muted-foreground italic">{visit.notes}</p>}
      </div>

      {visit.visitSummary && (
        <div className="rounded-md bg-muted/50 px-3 py-2 text-sm">
          <p>{visit.visitSummary}</p>
          {visit.outcomeByName && <p className="text-xs text-muted-foreground mt-1">Recorded by {visit.outcomeByName}</p>}
        </div>
      )}
      {visit.followUpOn && (
        <p className="flex items-center gap-1.5 text-xs font-medium text-sky-700 dark:text-sky-300">
          <CalendarClock className="w-3.5 h-3.5" />Follow-up needed by {displayDate(visit.followUpOn)}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        {visit.ride ? (
          <Link to="/transportation" className={cn("inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium hover:underline",
            visit.ride.status === "cancelled" ? "bg-muted text-muted-foreground" : "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300")}>
            <Bus className="w-3.5 h-3.5" />{RIDE_STATUS_LABELS[visit.ride.status]} · pickup {timeLabel(visit.ride.pickupTime)}
          </Link>
        ) : open && visit.startTime > nowIso ? (
          <RequestRideButton appointmentId={visit._id} hasResident={!!visit.leadId} />
        ) : null}
        <div className="ml-auto flex gap-1.5">
          {open && visit.startTime > nowIso && <Button size="sm" variant="ghost" onClick={onEdit} className="cursor-pointer">Edit</Button>}
          {open && <Button size="sm" variant={state === "needs_outcome" ? "default" : "secondary"} onClick={onOutcome} className="cursor-pointer">Record outcome</Button>}
        </div>
      </div>
    </div>
  );
}
