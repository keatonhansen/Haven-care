import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { CalendarCheck, Plus, Trash2, Users } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import { MEETING_BADGE, dayLabel, quarterLabel, type QuarterRow } from "../_lib/format.ts";

type Form = {
  meetingDate: string; administratorName: string; healthProfessionalName: string; healthProfessionalTitle: string;
  otherAttendees: string; topics: string; actionItems: string;
};

const DEFAULT_TOPICS = "Quarterly incidents and medication errors, falls, grievances, infection control, survey readiness";

function MeetingDialog({ open, onClose, locationId, defaultAdmin }: { open: boolean; onClose: () => void; locationId: Id<"locations">; defaultAdmin: string }) {
  const record = useMutation(api.qa.recordMeeting);
  const [form, setForm] = useState<Form>({
    meetingDate: todayLocal(), administratorName: defaultAdmin, healthProfessionalName: "", healthProfessionalTitle: "RN",
    otherAttendees: "", topics: DEFAULT_TOPICS, actionItems: "",
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const save = async () => {
    setBusy(true);
    try {
      await record({
        locationId, ...form,
        healthProfessionalTitle: form.healthProfessionalTitle || undefined,
        otherAttendees: form.otherAttendees || undefined,
        actionItems: form.actionItems || undefined,
      });
      toast.success("Meeting logged");
      onClose();
    } catch (e) {
      toast.error(errorText(e, "Could not log the meeting"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Log QA committee meeting</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1"><Label htmlFor="md">Meeting date</Label><Input id="md" type="date" max={todayLocal()} value={form.meetingDate} onChange={set("meetingDate")} /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1"><Label htmlFor="adm">Administrator</Label><Input id="adm" value={form.administratorName} onChange={set("administratorName")} placeholder="Jane Smith" /></div>
            <div className="space-y-1"><Label htmlFor="hp">Health care professional</Label><Input id="hp" value={form.healthProfessionalName} onChange={set("healthProfessionalName")} placeholder="Mary Jones" /></div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1"><Label htmlFor="hpt">Their credential</Label><Input id="hpt" value={form.healthProfessionalTitle} onChange={set("healthProfessionalTitle")} placeholder="RN, LPN, MD" /></div>
            <div className="space-y-1"><Label htmlFor="oth">Other attendees</Label><Input id="oth" value={form.otherAttendees} onChange={set("otherAttendees")} placeholder="Dietary manager, maintenance lead" /></div>
          </div>
          <div className="space-y-1"><Label htmlFor="top">What was reviewed</Label><Textarea id="top" rows={3} value={form.topics} onChange={set("topics")} /></div>
          <div className="space-y-1"><Label htmlFor="act">Action items</Label><Textarea id="act" rows={3} value={form.actionItems} onChange={set("actionItems")} placeholder="Who will do what, by when" /></div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={save} disabled={busy} className="cursor-pointer">{busy && <Spinner />}Save meeting</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Committee of at least the administrator and a health care professional, meeting quarterly (R432-270-5). */
export default function CommitteeLog({ locationId, quarters, canDelete, defaultAdmin }: { locationId: Id<"locations">; quarters: QuarterRow[]; canDelete: boolean; defaultAdmin: string }) {
  const meetings = useQuery(api.qa.listMeetings, { locationId });
  const remove = useMutation(api.qa.removeMeeting);
  const [open, setOpen] = useState(false);
  const del = async (id: Id<"qa_meetings">) => {
    try { await remove({ id }); toast.success("Meeting deleted"); } catch (e) { toast.error(errorText(e, "Could not delete")); }
  };
  const newButton = <Button size="sm" onClick={() => setOpen(true)} className="cursor-pointer"><Plus className="w-4 h-4" />Log meeting</Button>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {quarters.map((q) => (
            <Badge key={q.quarter} className={cn("text-xs", MEETING_BADGE[q.meetingStatus].className)}>{quarterLabel(q.quarter)}: {MEETING_BADGE[q.meetingStatus].label}</Badge>
          ))}
        </div>
        {newButton}
      </div>
      <p className="text-xs text-muted-foreground">The committee includes at least the administrator and a health care professional and meets at least once each quarter.</p>

      {meetings === undefined ? (
        <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24 w-full" />)}</div>
      ) : !meetings || meetings.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><CalendarCheck /></EmptyMedia>
            <EmptyTitle>No meetings logged</EmptyTitle>
            <EmptyDescription>Log each quarterly QA committee meeting with who attended and what was reviewed.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>{newButton}</EmptyContent>
        </Empty>
      ) : (
        <div className="space-y-3">
          {meetings.map((m) => (
            <Card key={m._id} className="py-4">
              <CardContent className="px-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-sm">{dayLabel(m.meetingDate)} <span className="text-muted-foreground font-normal">· {quarterLabel(m.quarter)}</span></p>
                    <p className="text-xs text-muted-foreground flex items-center gap-1 flex-wrap">
                      <Users className="w-3.5 h-3.5" />
                      {m.administratorName} (administrator), {m.healthProfessionalName}{m.healthProfessionalTitle ? `, ${m.healthProfessionalTitle}` : ""}
                      {m.otherAttendees ? `, ${m.otherAttendees}` : ""}
                    </p>
                  </div>
                  {canDelete && (
                    <Button size="icon" variant="ghost" onClick={() => del(m._id)} aria-label="Delete meeting" className="h-8 w-8 cursor-pointer shrink-0"><Trash2 className="w-4 h-4" /></Button>
                  )}
                </div>
                <div className="text-sm"><span className="text-xs font-medium text-muted-foreground">Reviewed: </span>{m.topics}</div>
                {m.actionItems && <div className="text-sm whitespace-pre-wrap"><span className="text-xs font-medium text-muted-foreground">Action items: </span>{m.actionItems}</div>}
                <p className="text-[11px] text-muted-foreground">Logged by {m.recordedByName}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      {open && <MeetingDialog open={open} onClose={() => setOpen(false)} locationId={locationId} defaultAdmin={defaultAdmin} />}
    </div>
  );
}
