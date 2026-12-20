import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { CalendarClock, RotateCcw, XCircle } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { cn } from "@/lib/utils.ts";
import MarkLostDialog from "./mark-lost-dialog.tsx";
import { STAGE_COLORS, STAGE_OPTIONS } from "../_lib/profile-labels.ts";

/** Move a prospect through the pipeline, set a follow-up, or mark them lost. Prospects only. */
export default function StageControls({ lead }: { lead: Doc<"leads"> }) {
  const updateStage = useMutation(api.leads.updateStage);
  const reactivateLead = useMutation(api.leads.reactivate);
  const setFollowUp = useMutation(api.leads.setFollowUp);
  const [markLostOpen, setMarkLostOpen] = useState(false);

  const run = async (fn: () => Promise<unknown>, ok: string, fail: string) => {
    try {
      await fn();
      toast.success(ok);
    } catch {
      toast.error(fail);
    }
  };

  return (
    <Card>
      <CardContent className="space-y-4">
        {lead.lostAt ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              This lead was marked lost{lead.lostReason ? ` (${lead.lostReason.replace(/_/g, " ")})` : ""}.
              {lead.lostNotes && ` ${lead.lostNotes}`}
            </p>
            <Button size="sm" variant="secondary" onClick={() => run(() => reactivateLead({ id: lead._id }), "Lead reactivated into the pipeline", "Failed to reactivate lead")} className="shrink-0 cursor-pointer">
              <RotateCcw className="size-3.5" /> Reactivate
            </Button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-medium text-muted-foreground">Move to stage:</p>
              {STAGE_OPTIONS.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  aria-pressed={lead.stage === s.value}
                  onClick={() => run(() => updateStage({ id: lead._id, stage: s.value }), `Stage updated to ${s.label}`, "Failed to update stage")}
                  className={cn(
                    "min-h-8 cursor-pointer rounded-full border px-3 text-xs font-medium transition-colors max-md:min-h-11",
                    lead.stage === s.value ? `${STAGE_COLORS[s.value]} border-transparent` : "border-border bg-background hover:bg-accent",
                  )}
                >
                  {s.label}
                </button>
              ))}
              <Button size="sm" variant="ghost" className="cursor-pointer text-destructive hover:text-destructive" onClick={() => setMarkLostOpen(true)}>
                <XCircle className="size-3.5" /> Mark Lost
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t pt-3">
              <Label htmlFor="follow-up" className="flex shrink-0 items-center gap-1.5 text-sm font-medium text-muted-foreground">
                <CalendarClock className="size-3.5" /> Next follow-up:
              </Label>
              <Input
                id="follow-up"
                type="date"
                value={lead.nextFollowUpDate ?? ""}
                onChange={(e) => {
                  const value = e.target.value;
                  void run(() => setFollowUp({ id: lead._id, nextFollowUpDate: value || undefined }), value ? "Follow-up date set" : "Follow-up date cleared", "Failed to update follow-up date");
                }}
                className="h-8 w-40 text-sm"
              />
            </div>
          </>
        )}
        <MarkLostDialog leadId={lead._id} open={markLostOpen} onClose={() => setMarkLostOpen(false)} />
      </CardContent>
    </Card>
  );
}
