import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import { ClipboardCheck, PenLine, Plus } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { describeDue } from "@/convex/clinicalReviewLogic.ts";
import { cosignDeadline, cosignState, describeDeadline } from "@/convex/medOversightLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import { useNow } from "@/pages/time-clock/_lib/use-now.ts";
import { CosignDialog } from "@/pages/med-safety/_components/cosign-queue.tsx";
import Choice from "../state-assessment/choice.tsx";
import { DUE_STYLES, fmtDay } from "../../_lib/due-styles.ts";

const CREDENTIALS = { rn: "Registered nurse", pharmacist: "Pharmacist" } as const;

function ReviewDialog({ leadId, medCount, defaultName, onClose }: { leadId: Id<"leads">; medCount: number; defaultName: string; onClose: () => void }) {
  const add = useMutation(api.medOversight.addReview);
  const [date, setDate] = useState(todayLocal);
  const [name, setName] = useState(defaultName);
  const [credential, setCredential] = useState<keyof typeof CREDENTIALS>("rn");
  const [findings, setFindings] = useState("");
  const [recs, setRecs] = useState("");
  const [notified, setNotified] = useState(false);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await add({ leadId, reviewDate: date, reviewerName: name, reviewerCredential: credential, findings, recommendations: recs.trim() || undefined, physicianNotified: notified });
      toast.success("Medication review recorded. Next one is due in 6 months.");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the review"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Medication regimen review</DialogTitle>
          <DialogDescription>Review all {medCount} active medications for interactions, duplicates, side effects and whether each is still needed.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="mr-date">Review date</Label>
              <Input id="mr-date" type="date" value={date} max={todayLocal()} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mr-name">Reviewer</Label>
              <Input id="mr-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Smith" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Reviewer is a</Label>
            <Choice label="Reviewer credential" options={CREDENTIALS} value={credential} onChange={setCredential} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mr-find">Findings</Label>
            <Textarea id="mr-find" rows={3} value={findings} onChange={(e) => setFindings(e.target.value)} placeholder="No interactions found. Resident still needs all medications." />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mr-rec">Recommendations (optional)</Label>
            <Textarea id="mr-rec" rows={2} value={recs} onChange={(e) => setRecs(e.target.value)} placeholder="Ask physician about tapering the evening sleep aid" />
          </div>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <Checkbox checked={notified} onCheckedChange={(c) => setNotified(c === true)} />
            Physician told about the recommendations
          </label>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button disabled={!date || !name.trim() || !findings.trim() || busy} onClick={save} className="cursor-pointer">{busy && <Spinner />}Save review</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 6-month medication review plus this resident's medication changes awaiting a nurse co-sign. */
export default function MedOversightCard({ leadId }: { leadId: Id<"leads"> }) {
  const [today] = useState(todayLocal);
  const data = useQuery(api.medOversight.forResident, { leadId, today });
  const me = useQuery(api.users.getCurrentUser);
  const now = useNow(60_000);
  const [reviewing, setReviewing] = useState(false);
  const [signing, setSigning] = useState<Id<"med_cosigns">[] | null>(null);

  if (data === undefined) return <Skeleton className="h-36 w-full rounded-xl" />;
  if (data === null) return null;
  const { due } = data;
  const last = data.reviews[0];
  const dueLabel = due.status === "missing" ? "Not on file" : due.status === "ok" ? "Current" : describeDue(due.dueDate ?? today, today);
  const signable = data.canCosign ? data.pendingCosigns.filter((c) => c.enteredBy !== data.myId) : [];

  return (
    <Card className="py-4">
      <CardContent className="px-4 space-y-3">
        <div className="flex flex-wrap items-start gap-3">
          <div className="basis-full sm:basis-0 sm:flex-1 min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="flex items-center gap-1.5 font-semibold"><ClipboardCheck className="w-4 h-4 text-primary" />Medication review</h3>
              <Badge className={DUE_STYLES[due.status]}>{dueLabel}</Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              {due.detail}{due.dueDate ? ` · due ${fmtDay(due.dueDate)}` : ""}. An RN or pharmacist reviews every medication at least every 6 months.
            </p>
          </div>
          {data.canReview && <Button size="sm" onClick={() => setReviewing(true)} className="cursor-pointer"><Plus className="w-4 h-4" />Record review</Button>}
        </div>

        {last ? (
          <div className="rounded-lg border px-3 py-2.5 space-y-1">
            <p className="text-sm font-medium">
              {fmtDay(last.reviewDate)} · {last.reviewerName}, {last.reviewerCredential === "rn" ? "RN" : "Pharmacist"}
              <span className="font-normal text-muted-foreground"> · {last.medCount} meds</span>
            </p>
            <p className="text-xs text-muted-foreground">{last.findings}</p>
            {last.recommendations && (
              <p className="text-xs"><span className="text-muted-foreground">Recommendations:</span> {last.recommendations}
                {last.physicianNotified ? " (physician told)" : " (physician not yet told)"}</p>
            )}
            {data.reviews.length > 1 && <p className="text-xs text-muted-foreground">{data.reviews.length - 1} earlier review{data.reviews.length > 2 ? "s" : ""} on file</p>}
          </div>
        ) : (
          <p className="rounded-lg border border-dashed px-3 py-3 text-center text-sm text-muted-foreground">No medication review on file.</p>
        )}

        {data.pendingCosigns.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <p className="text-xs font-medium text-muted-foreground flex-1">Waiting for nurse co-sign</p>
              {signable.length > 0 && (
                <Button size="sm" variant="secondary" onClick={() => setSigning(signable.map((c) => c._id))} className="cursor-pointer">
                  <PenLine className="w-3.5 h-3.5" />Co-sign {signable.length}
                </Button>
              )}
            </div>
            <div className="rounded-lg border divide-y">
              {data.pendingCosigns.map((c) => {
                const late = cosignState(c.enteredAt, null, now) === "overdue";
                return (
                  <div key={c._id} className="flex items-start gap-2 px-3 py-2">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm truncate">{c.medName} <span className="text-muted-foreground">({c.action})</span></p>
                      <p className="text-xs text-muted-foreground truncate">{c.summary} · {c.enteredByName}</p>
                    </div>
                    <Badge className={cn("shrink-0", late ? DUE_STYLES.overdue : DUE_STYLES.due_soon)}>{describeDeadline(cosignDeadline(c.enteredAt), now)}</Badge>
                  </div>
                );
              })}
            </div>
            <Link to="/med-safety?tab=cosign" className="text-xs text-primary hover:underline">See all co-signs</Link>
          </div>
        )}
      </CardContent>
      {reviewing && <ReviewDialog leadId={leadId} medCount={data.activeMeds.length} defaultName={me?.name ?? ""} onClose={() => setReviewing(false)} />}
      {signing && <CosignDialog ids={signing} defaultName={me?.name ?? ""} onClose={() => setSigning(null)} />}
    </Card>
  );
}
