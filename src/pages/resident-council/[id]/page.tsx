import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Authenticated, AuthLoading, Unauthenticated, useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { ArrowLeft, Ban, CalendarDays, Clock, MapPin, MessageSquarePlus, NotebookPen, Pencil, Printer, Trash2, Users } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { displayDate } from "@/lib/day.ts";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { MEETING_STATUS, timeLabel } from "../_lib/council.ts";
import ConcernCard from "../_components/concern-card.tsx";
import { AddConcernDialog } from "../_components/concern-dialogs.tsx";
import MeetingDialog from "../_components/meeting-dialog.tsx";
import MinutesDialog from "../_components/minutes-dialog.tsx";
import { printMeeting } from "../_lib/print.ts";

function Section({ title, count, children, action }: { title: string; count?: number; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">{title}{count !== undefined && <span className="text-muted-foreground font-normal"> ({count})</span>}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function MeetingInner({ id }: { id: string }) {
  const data = useQuery(api.council.meeting, { id });
  const board = useQuery(api.council.board, data ? { locationId: data.meeting.locationId } : "skip");
  const cancel = useMutation(api.council.cancel);
  const remove = useMutation(api.council.remove);
  const navigate = useNavigate();
  const { confirm, ConfirmDialog } = useConfirm();
  const [dialog, setDialog] = useState<"edit" | "minutes" | "concern" | null>(null);

  if (data === undefined || (data && board === undefined)) {
    return <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-32" /><Skeleton className="h-48" /></div>;
  }
  if (!data || !board) {
    return (
      <div className="p-6 max-w-4xl mx-auto">
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><CalendarDays /></EmptyMedia>
            <EmptyTitle>Meeting not found</EmptyTitle>
            <EmptyDescription>It may have been deleted, or it belongs to another community.</EmptyDescription>
          </EmptyHeader>
          <Button asChild variant="secondary" className="cursor-pointer"><Link to="/resident-council">Back to Resident Council</Link></Button>
        </Empty>
      </div>
    );
  }

  const { meeting, attendees, concerns, oldBusiness } = data;
  const status = MEETING_STATUS[meeting.status];
  const manage = board.canManage;
  const live = meeting.status !== "cancelled";

  const onCancel = async () => {
    if (!(await confirm({ title: "Cancel this meeting?", description: "Its open concerns still carry forward.", confirmLabel: "Cancel meeting", destructive: true }))) return;
    try { await cancel({ id: meeting._id }); toast.success("Meeting cancelled"); } catch (err) { toast.error(errorText(err, "Couldn't cancel")); }
  };
  const onDelete = async () => {
    if (!(await confirm({ title: "Delete this meeting?", description: "The minutes and every concern logged at it are removed. Grievances and tasks made from them are kept.", confirmLabel: "Delete", destructive: true }))) return;
    try { await remove({ id: meeting._id }); toast.success("Meeting deleted"); navigate("/resident-council"); } catch (err) { toast.error(errorText(err, "Couldn't delete")); }
  };

  const cardProps = { staff: board.staff, canManage: manage, meId: board.meId };

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-6">
      <Link to="/resident-council" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground cursor-pointer">
        <ArrowLeft className="w-4 h-4" />Resident Council
      </Link>

      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-60 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold">Council meeting</h1>
            <Badge className={cn("border-0", status.className)}>{status.label}</Badge>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <span className="flex items-center gap-1.5"><CalendarDays className="w-4 h-4" />{displayDate(meeting.meetingDate)}</span>
            {meeting.startTime && <span className="flex items-center gap-1.5"><Clock className="w-4 h-4" />{timeLabel(meeting.startTime)}</span>}
            {meeting.place && <span className="flex items-center gap-1.5"><MapPin className="w-4 h-4" />{meeting.place}</span>}
            <span>{board.locationName}</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" className="cursor-pointer" onClick={() => printMeeting({ meeting, attendees, concerns, oldBusiness, locationName: board.locationName })}>
            <Printer className="w-4 h-4" />Print
          </Button>
          {manage && live && <Button variant="secondary" className="cursor-pointer" onClick={() => setDialog("edit")}><Pencil className="w-4 h-4" />Edit</Button>}
          {manage && live && <Button className="cursor-pointer" onClick={() => setDialog("minutes")}><NotebookPen className="w-4 h-4" />{meeting.status === "held" ? "Edit minutes" : "Record minutes"}</Button>}
        </div>
      </div>

      <Section title="Agenda">
        <div className="rounded-xl border bg-card p-4 space-y-3 text-sm">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground mb-1">Old business</p>
            {oldBusiness.length === 0
              ? <p className="text-muted-foreground">No open concerns from earlier meetings.</p>
              : <p>{oldBusiness.length} open concern{oldBusiness.length === 1 ? "" : "s"} carried forward (listed below).</p>}
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground mb-1">New business</p>
            <p className="whitespace-pre-wrap break-words">{meeting.agenda || <span className="text-muted-foreground">Nothing added yet.</span>}</p>
          </div>
        </div>
      </Section>

      {oldBusiness.length > 0 && (
        <Section title="Old business" count={oldBusiness.length}>
          <div className="grid gap-3">{oldBusiness.map((c) => <ConcernCard key={c._id} concern={c} showMeeting {...cardProps} />)}</div>
        </Section>
      )}

      <Section title="Concerns raised" count={concerns.length}
        action={manage && live && <Button size="sm" onClick={() => setDialog("concern")} className="cursor-pointer"><MessageSquarePlus className="w-4 h-4" />Log concern</Button>}>
        {concerns.length === 0
          ? <p className="text-sm text-muted-foreground rounded-xl border border-dashed p-4">No concerns logged at this meeting yet.</p>
          : <div className="grid gap-3">{concerns.map((c) => <ConcernCard key={c._id} concern={c} {...cardProps} />)}</div>}
      </Section>

      <Section title="Attendance" count={attendees.length}>
        <div className="rounded-xl border bg-card p-4 text-sm space-y-2">
          {meeting.status !== "held" ? (
            <p className="text-muted-foreground">Recorded with the minutes after the meeting.</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-1.5">
                {attendees.length === 0 ? <span className="text-muted-foreground">No residents recorded.</span>
                  : attendees.map((a) => <Badge key={a._id} variant="secondary"><Users className="w-3 h-3" />{a.name}</Badge>)}
              </div>
              {meeting.otherAttendees && <p><span className="text-muted-foreground">Staff and guests:</span> {meeting.otherAttendees}</p>}
            </>
          )}
        </div>
      </Section>

      <Section title="Minutes">
        <div className="rounded-xl border bg-card p-4 text-sm">
          {meeting.minutes
            ? <p className="whitespace-pre-wrap break-words">{meeting.minutes}</p>
            : <p className="text-muted-foreground">No minutes recorded yet.</p>}
          {meeting.recordedByName && <p className="text-xs text-muted-foreground pt-3">Recorded by {meeting.recordedByName}</p>}
        </div>
      </Section>

      {manage && (
        <div className="flex flex-wrap gap-2 border-t pt-4">
          {meeting.status === "scheduled" && <Button variant="ghost" className="cursor-pointer" onClick={onCancel}><Ban className="w-4 h-4" />Cancel meeting</Button>}
          <Button variant="ghost" className="cursor-pointer text-destructive" onClick={onDelete}><Trash2 className="w-4 h-4" />Delete meeting</Button>
        </div>
      )}

      {dialog === "edit" && <MeetingDialog mode="edit" meeting={meeting} onClose={() => setDialog(null)} />}
      {dialog === "minutes" && <MinutesDialog meeting={meeting} onClose={() => setDialog(null)} />}
      {dialog === "concern" && <AddConcernDialog meetingId={meeting._id} staff={board.staff} onClose={() => setDialog(null)} />}
      {ConfirmDialog}
    </div>
  );
}

export default function CouncilMeetingPage() {
  const { id = "" } = useParams();
  return (
    <>
      <AuthLoading><div className="p-6 max-w-4xl mx-auto"><Skeleton className="h-64 w-full" /></div></AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <p className="text-muted-foreground">Sign in to view council meetings.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated><MeetingInner id={id} /></Authenticated>
    </>
  );
}
