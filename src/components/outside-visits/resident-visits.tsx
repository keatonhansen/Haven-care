import { useState } from "react";
import { useQuery } from "convex/react";
import { Plus, Stethoscope } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import OutcomeDialog from "./outcome-dialog.tsx";
import VisitCard from "./visit-card.tsx";
import VisitDialog from "./visit-dialog.tsx";
import type { Visit } from "./visit-lib.ts";

/** A resident's outside visits on their own page: upcoming first, then history. */
export default function ResidentVisits({ leadId }: { leadId: Id<"leads"> }) {
  const visits = useQuery(api.outsideVisits.forResident, { leadId });
  const [booking, setBooking] = useState(false);
  const [editing, setEditing] = useState<Visit | null>(null);
  const [recording, setRecording] = useState<Visit | null>(null);
  const nowIso = new Date().toISOString();

  if (visits === null) return null;
  const upcoming = (visits ?? []).filter((v) => v.status === "scheduled").sort((a, b) => a.startTime.localeCompare(b.startTime));
  const past = (visits ?? []).filter((v) => v.status !== "scheduled");

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium flex items-center gap-1.5"><Stethoscope className="w-4 h-4 text-teal-700" />Outside visits</h3>
        <Button size="sm" onClick={() => setBooking(true)} className="gap-1.5 cursor-pointer"><Plus className="w-3.5 h-3.5" />Book visit</Button>
      </div>
      {visits === undefined ? (
        <Skeleton className="h-28 w-full" />
      ) : visits.length === 0 ? (
        <p className="text-sm text-muted-foreground border rounded-lg py-6 text-center">No doctor, dental, eye or hearing visits yet.</p>
      ) : (
        <>
          {upcoming.map((v) => <VisitCard key={v._id} visit={v} nowIso={nowIso} showResident={false} onEdit={() => setEditing(v)} onOutcome={() => setRecording(v)} />)}
          {past.length > 0 && <p className="text-xs font-medium text-muted-foreground pt-2">Past visits</p>}
          {past.map((v) => <VisitCard key={v._id} visit={v} nowIso={nowIso} showResident={false} onEdit={() => setEditing(v)} onOutcome={() => setRecording(v)} />)}
        </>
      )}
      {booking && <VisitDialog leadId={leadId} onClose={() => setBooking(false)} />}
      {editing && <VisitDialog visit={editing} onClose={() => setEditing(null)} />}
      {recording && <OutcomeDialog visit={recording} onClose={() => setRecording(null)} />}
    </div>
  );
}
