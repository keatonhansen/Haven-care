import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { ChevronRight, ClipboardCheck, Plus } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { ASSESSMENT_TYPES, STATE_AREAS, type AssessmentType } from "@/convex/stateAssessmentLogic.ts";
import { describeDue } from "@/convex/clinicalReviewLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import { DUE_STYLES, fmtDay } from "../../_lib/due-styles.ts";
import Choice from "./choice.tsx";
import AssessmentEditor from "./editor.tsx";

function NewDialog({ leadId, hasSigned, onCreated, onClose }: {
  leadId: Id<"leads">; hasSigned: boolean; onCreated: (id: Id<"state_assessments">) => void; onClose: () => void;
}) {
  const create = useMutation(api.stateAssessments.create);
  const [type, setType] = useState<AssessmentType>(hasSigned ? "six_month" : "initial");
  const [date, setDate] = useState(todayLocal());
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      onCreated(await create({ leadId, assessmentType: type, assessmentDate: date }));
    } catch (err) {
      toast.error(errorText(err, "Couldn't start the assessment"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New state assessment</DialogTitle>
          <DialogDescription>
            {hasSigned && type !== "initial" ? "Starts from the last signed assessment so you only update what changed." : "Covers the 12 areas required by R432-270-3(3)."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Assessment type</Label>
            <Choice label="Assessment type" options={ASSESSMENT_TYPES} value={type} onChange={setType} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="new-date">Assessment date</Label>
            <Input id="new-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={submit} disabled={!date || busy} className="cursor-pointer">{busy && <Spinner />}Start</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Utah Type I/II resident assessment: due status, history and the signed form. Top of the Assessments tab. */
export default function StateAssessmentCard({ leadId }: { leadId: Id<"leads"> }) {
  const [today] = useState(todayLocal);
  const data = useQuery(api.stateAssessments.forResident, { leadId, today });
  const me = useQuery(api.users.getCurrentUser);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<Id<"state_assessments"> | null>(null);

  if (data === undefined) return <Skeleton className="h-40 w-full rounded-xl" />;
  if (data === null) return null;

  const { due, history } = data;
  const draft = history.find((h) => h.status === "draft");
  const hasSigned = history.some((h) => h.status === "signed");
  const dueLabel = due.status === "missing" ? "Not on file" : due.status === "ok" ? "Current" : describeDue(due.dueDate ?? today, today);

  return (
    <Card className="py-4">
      <CardContent className="px-4 space-y-3">
        <div className="flex flex-wrap items-start gap-3">
          <div className="basis-full sm:basis-0 sm:flex-1 min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="flex items-center gap-1.5 font-semibold"><ClipboardCheck className="w-4 h-4 text-primary" />Utah resident assessment</h3>
              <Badge className={cn("shrink-0", DUE_STYLES[due.status])}>{dueLabel}</Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              {due.detail}{due.dueDate ? ` · due ${fmtDay(due.dueDate)}` : ""}. Signed by an RN before move-in, every 6 months and after a significant change.
            </p>
          </div>
          {data.canEdit && (
            draft ? (
              <Button size="sm" onClick={() => setOpenId(draft._id)} className="cursor-pointer">Continue draft</Button>
            ) : (
              <Button size="sm" onClick={() => setCreating(true)} className="cursor-pointer"><Plus className="w-4 h-4" />New assessment</Button>
            )
          )}
        </div>

        {history.length > 0 ? (
          <div className="rounded-lg border divide-y">
            {history.map((h) => (
              <button key={h._id} type="button" onClick={() => setOpenId(h._id)} className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/50 cursor-pointer">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{ASSESSMENT_TYPES[h.assessmentType]} · {fmtDay(h.assessmentDate)}</p>
                  <p className="text-xs text-muted-foreground truncate">
                    {h.status === "signed"
                      ? `${h.criteria === "type_i" ? "Type I" : "Type II"} · signed by ${h.signerName}, ${h.signerCredential}`
                      : `${h.areasDone} of ${STATE_AREAS.length} areas complete`}
                  </p>
                </div>
                <Badge variant={h.status === "signed" ? "default" : "secondary"} className="shrink-0">{h.status === "signed" ? "Signed" : "Draft"}</Badge>
                <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
              </button>
            ))}
          </div>
        ) : (
          <p className="rounded-lg border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">No state assessments yet.</p>
        )}
      </CardContent>

      {creating && (
        <NewDialog leadId={leadId} hasSigned={hasSigned} onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); setOpenId(id); }} />
      )}
      {openId && (
        <AssessmentEditor id={openId} canEdit={data.canEdit} canSign={data.canSign} signerName={me?.name ?? ""} onClose={() => setOpenId(null)} />
      )}
    </Card>
  );
}
