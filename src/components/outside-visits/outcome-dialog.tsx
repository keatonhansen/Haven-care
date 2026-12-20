import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import { LIMITS } from "@/convex/outsideVisitLogic.ts";
import type { VisitOutcome } from "@/convex/outsideVisitLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { localDay } from "./visit-lib.ts";
import type { Visit } from "./visit-lib.ts";

const OUTCOMES: { id: VisitOutcome; label: string }[] = [
  { id: "completed", label: "Went to the visit" },
  { id: "cancelled", label: "Cancelled" },
  { id: "no_show", label: "Missed it" },
];

/** After the visit: what happened, what the provider said, and when they want to see the resident again. */
export default function OutcomeDialog({ visit, onClose }: { visit: Visit; onClose: () => void }) {
  const record = useMutation(api.outsideVisits.recordOutcome);
  const [outcome, setOutcome] = useState<VisitOutcome>("completed");
  const [summary, setSummary] = useState(visit.visitSummary ?? "");
  const [followUpOn, setFollowUpOn] = useState(visit.followUpOn ?? "");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    setSaving(true);
    try {
      const { rideCancelled } = await record({
        id: visit._id, outcome, visitSummary: summary || undefined,
        followUpOn: outcome === "completed" && followUpOn ? followUpOn : undefined,
      });
      toast.success(rideCancelled ? "Saved. The ride was cancelled too." : "Visit outcome saved");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the outcome"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>How did the visit go?</DialogTitle>
          <DialogDescription>{visit.residentName} · {visit.title}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {OUTCOMES.map((o) => (
              <Button key={o.id} size="sm" variant={outcome === o.id ? "default" : "secondary"} onClick={() => setOutcome(o.id)} className="cursor-pointer">
                {o.label}
              </Button>
            ))}
          </div>
          <div className="space-y-1.5">
            <Label>{outcome === "completed" ? "What the provider said" : "Why"}</Label>
            <Textarea
              value={summary} maxLength={LIMITS.summary} rows={3} onChange={(e) => setSummary(e.target.value)}
              placeholder={outcome === "completed" ? "New glasses prescription. Recheck pressure in 3 months." : "Resident not feeling well, rescheduling"}
            />
          </div>
          {outcome === "completed" && (
            <div className="space-y-1.5">
              <Label>Follow-up visit by</Label>
              <Input type="date" value={followUpOn} min={localDay(visit.startTime)} onChange={(e) => setFollowUpOn(e.target.value)} className="w-44" />
            </div>
          )}
          {outcome !== "completed" && visit.ride?.status === "scheduled" && (
            <p className="text-xs text-amber-700 dark:text-amber-300">The booked ride will be cancelled.</p>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={submit} disabled={saving} className="cursor-pointer">{saving ? "Saving..." : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
