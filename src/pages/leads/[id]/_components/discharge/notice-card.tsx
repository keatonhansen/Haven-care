import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { plural } from "@/lib/plural.ts";
import { CheckCircle2, Circle, Printer } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { dayLabel, errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import type { DischargeNotice } from "./notice-letter.tsx";

const STATUS = {
  active: { label: "Active", className: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300" },
  completed: { label: "Completed", className: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400" },
  rescinded: { label: "Rescinded", className: "bg-muted text-muted-foreground" },
} as const;

function Step({ done, late, title, children }: { done: boolean; late?: boolean; title: string; children?: React.ReactNode }) {
  return (
    <div className="flex gap-2.5">
      {done ? <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" /> : <Circle className={cn("w-4 h-4 shrink-0 mt-0.5", late ? "text-destructive" : "text-muted-foreground")} />}
      <div className="flex-1 min-w-0 space-y-1.5">
        <p className={cn("text-sm font-medium", late && !done && "text-destructive")}>{title}</p>
        {children}
      </div>
    </div>
  );
}

export default function NoticeCard({ notice: n, canEdit, onPrint }: { notice: DischargeNotice; canEdit: boolean; onPrint: () => void }) {
  const sendCopy = useMutation(api.dischargeNotices.recordOmbudsmanCopy);
  const conference = useMutation(api.dischargeNotices.recordConference);
  const transition = useMutation(api.dischargeNotices.recordTransition);
  const setStatus = useMutation(api.dischargeNotices.setStatus);
  const [requested, setRequested] = useState(todayLocal());
  const [held, setHeld] = useState(todayLocal());
  const [confNotes, setConfNotes] = useState("");
  const [prepNotes, setPrepNotes] = useState("");
  const active = n.status === "active" && canEdit;

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); toast.success(ok); } catch (e) { toast.error(errorText(e, "Could not save")); }
  };

  return (
    <Card className="py-4">
      <CardContent className="px-4 space-y-4">
        <div className="flex flex-wrap items-start gap-2">
          <div className="flex-1 min-w-0">
            <p className="font-semibold text-sm">{n.reasonLabel}</p>
            <p className="text-xs text-muted-foreground">
              Notice {dayLabel(n.noticeDate)} · move {dayLabel(n.effectiveDate)} · {plural(n.daysNotice, "day")}
              {n.destination ? ` · to ${n.destination}` : ""}
            </p>
          </div>
          <Badge className={cn("text-xs", STATUS[n.status].className)}>{STATUS[n.status].label}</Badge>
          <Button size="sm" variant="secondary" onClick={onPrint} className="cursor-pointer"><Printer className="w-4 h-4" />Print notice</Button>
        </div>
        <p className="text-sm">{n.reasonDetails}</p>

        <div className="space-y-3 rounded-lg border p-3">
          <Step done title={`Delivered ${n.deliveryMethod === "hand" ? "by hand" : "by certified mail"} to ${n.deliveredTo}`}>
            {n.certifiedMailNumber && <p className="text-xs text-muted-foreground">Tracking #{n.certifiedMailNumber}</p>}
          </Step>

          {n.facilityInitiated && (
            <Step done={!!n.ombudsmanSentAt} late={n.ombudsmanLate} title={n.ombudsmanSentAt ? `Ombudsman copy sent by ${n.ombudsmanMethod} ${dayLabel(n.ombudsmanSentAt.slice(0, 10))}` : n.ombudsmanLate ? "Ombudsman copy is late (due the day of notice)" : "Send the ombudsman a copy today"}>
              {active && !n.ombudsmanSentAt && (
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" onClick={() => run(() => sendCopy({ id: n._id, method: "email" }), "Ombudsman copy recorded")} className="cursor-pointer">Sent by email</Button>
                  <Button size="sm" variant="secondary" onClick={() => run(() => sendCopy({ id: n._id, method: "fax" }), "Ombudsman copy recorded")} className="cursor-pointer">Sent by fax</Button>
                </div>
              )}
            </Step>
          )}

          {n.facilityInitiated && (
            <Step
              done={!!n.conferenceHeldDate || (!n.conferenceRequestedDate && todayLocal() > n.conferenceDeadline)}
              title={
                n.conferenceHeldDate ? `Conference held ${dayLabel(n.conferenceHeldDate)}`
                  : n.conferenceRequestedDate ? `Conference requested ${dayLabel(n.conferenceRequestedDate)}, not yet held`
                    : todayLocal() > n.conferenceDeadline ? "No conference requested within 5 days"
                      : `Conference may be requested until ${dayLabel(n.conferenceDeadline)}`
              }
            >
              {n.conferenceNotes && <p className="text-xs text-muted-foreground whitespace-pre-wrap">{n.conferenceNotes}</p>}
              {active && !n.conferenceRequestedDate && (
                <div className="flex flex-wrap gap-2 items-center">
                  <Input type="date" value={requested} onChange={(e) => setRequested(e.target.value)} className="h-8 w-40" aria-label="Date requested" />
                  <Button size="sm" variant="secondary" onClick={() => run(() => conference({ id: n._id, requestedDate: requested }), "Request recorded")} className="cursor-pointer">Record request</Button>
                </div>
              )}
              {active && n.conferenceRequestedDate && !n.conferenceHeldDate && (
                <div className="space-y-2">
                  <Textarea rows={2} value={confNotes} onChange={(e) => setConfNotes(e.target.value)} placeholder="Who attended and what was decided" />
                  <div className="flex flex-wrap gap-2 items-center">
                    <Input type="date" value={held} onChange={(e) => setHeld(e.target.value)} className="h-8 w-40" aria-label="Date held" />
                    <Button size="sm" variant="secondary" onClick={() => run(() => conference({ id: n._id, heldDate: held, notes: confNotes }), "Conference recorded")} className="cursor-pointer">Record conference</Button>
                  </div>
                </div>
              )}
            </Step>
          )}

          <Step done={!!n.transitionPrepDone} title={n.transitionPrepDone ? "Transition preparation documented" : "Document preparation and orientation for a safe move"}>
            {n.transitionNotes && <p className="text-xs text-muted-foreground whitespace-pre-wrap">{n.transitionNotes}</p>}
            {active && !n.transitionPrepDone && (
              <div className="space-y-2">
                <Textarea rows={2} value={prepNotes} onChange={(e) => setPrepNotes(e.target.value)} placeholder="e.g. Toured new facility with daughter, sent med list and care plan, arranged transport" />
                <Button size="sm" variant="secondary" onClick={() => run(() => transition({ id: n._id, notes: prepNotes }), "Transition documented")} className="cursor-pointer">Save</Button>
              </div>
            )}
          </Step>
        </div>

        {active && (
          <div className="flex flex-wrap gap-2 justify-end">
            <Button size="sm" variant="ghost" onClick={() => run(() => setStatus({ id: n._id, status: "rescinded" }), "Notice rescinded")} className="cursor-pointer">Rescind notice</Button>
            <Button size="sm" onClick={() => run(() => setStatus({ id: n._id, status: "completed" }), "Discharge completed")} disabled={!n.transitionPrepDone} className="cursor-pointer">Mark discharge complete</Button>
          </div>
        )}
        <p className="text-[11px] text-muted-foreground">Issued by {n.createdByName}</p>
      </CardContent>
    </Card>
  );
}
