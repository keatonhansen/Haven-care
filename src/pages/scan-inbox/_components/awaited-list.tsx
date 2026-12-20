import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { CalendarClock, CheckCircle2, Clock, Hourglass, Plus, X } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { displayDate, localToday } from "@/lib/day.ts";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import type { Person } from "../_lib/inbox.ts";
import AwaitedDialog from "./awaited-dialog.tsx";

type Props = { locationId: Id<"locations">; staff: Person[]; residents: Person[]; canFileStaff: boolean };

/** Documents staff are waiting to receive, and which ones have already come in. */
export default function AwaitedList({ locationId, staff, residents, canFileStaff }: Props) {
  const items = useQuery(api.scanAlerts.listAwaited, { locationId });
  const cancel = useMutation(api.scanAlerts.cancelAwaited);
  const [adding, setAdding] = useState(false);
  const today = localToday();

  const addButton = <Button size="sm" onClick={() => setAdding(true)} className="cursor-pointer"><Plus />Waiting for a document</Button>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex-1 text-sm text-muted-foreground">Requested a physician order, TB result or other paperwork? Add it here and you'll be alerted the moment it's scanned or faxed in.</p>
        {items && items.length > 0 && addButton}
      </div>

      {items === undefined ? (
        <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16 w-full rounded-xl" />)}</div>
      ) : !items || items.length === 0 ? (
        <Empty className="rounded-xl border border-dashed">
          <EmptyHeader>
            <EmptyMedia variant="icon"><Hourglass /></EmptyMedia>
            <EmptyTitle>Not waiting on anything</EmptyTitle>
            <EmptyDescription>Missing documents are still caught automatically when they arrive.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>{addButton}</EmptyContent>
        </Empty>
      ) : (
        <div className="divide-y rounded-xl border bg-card">
          {items.map((d) => {
            const late = d.status === "waiting" && !!d.dueDate && d.dueDate < today;
            return (
              <div key={d._id} className="flex items-start gap-3 px-3 py-3">
                <div className={cn(
                  "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg",
                  d.status === "arrived" ? "bg-emerald-100 text-emerald-700" : "bg-primary/10 text-primary",
                )}>
                  {d.status === "arrived" ? <CheckCircle2 className="size-4" /> : <Clock className="size-4" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium">{d.label} for {d.personName}</p>
                    {d.status === "arrived" && <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">Arrived, ready to file</Badge>}
                    {late && <Badge variant="destructive">Late</Badge>}
                  </div>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                    {d.fromWhom && <span>From {d.fromWhom}</span>}
                    {d.dueDate && <span className="flex items-center gap-1"><CalendarClock className="size-3" />Expected {displayDate(d.dueDate)}</span>}
                    <span>Added by {d.requestedByName} {formatDistanceToNow(new Date(d.requestedAt), { addSuffix: true })}</span>
                  </p>
                  {d.notes && <p className="mt-0.5 text-xs text-muted-foreground">{d.notes}</p>}
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  title="No longer waiting"
                  className="size-8 shrink-0 cursor-pointer text-muted-foreground hover:text-destructive"
                  onClick={() => void cancel({ id: d._id }).then(() => toast.success("Removed")).catch((err) => toast.error(errorText(err, "Couldn't remove")))}
                >
                  <X className="size-4" />
                </Button>
              </div>
            );
          })}
        </div>
      )}

      <AwaitedDialog open={adding} onClose={() => setAdding(false)} locationId={locationId} staff={staff} residents={residents} canFileStaff={canFileStaff} />
    </div>
  );
}
