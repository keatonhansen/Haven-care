import { useStaffSession } from "@/lib/staff-session.ts";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { format } from "date-fns";
import { ShieldAlert, Siren } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import { BREAK_GLASS_MINUTES, MAX_REASON_LENGTH, MIN_REASON_LENGTH, reasonProblem } from "@/convex/securityLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { StatusBanner } from "@/components/status-badge.tsx";

/** Shown when a record is outside someone's normal access: they can open it in an emergency, with a reason. */
export function BreakGlassGate({ leadId }: { leadId: string }) {
  const navigate = useNavigate();
  const breakGlass = useMutation(api.security.breakGlass);
  const sessionId = useStaffSession();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const problem = reasonProblem(reason);

  const submit = async () => {
    if (problem) return void toast.error(problem);
    setSaving(true);
    try {
      await breakGlass({ leadId, reason, sessionId: sessionId ?? undefined });
      toast.success("Emergency access granted. The Executive Director has been notified.");
      setOpen(false);
    } catch (e) {
      toast.error(e instanceof ConvexError && typeof (e.data as { message?: unknown })?.message === "string" ? (e.data as { message: string }).message : "Couldn't open the record");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-6">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon"><ShieldAlert /></EmptyMedia>
          <EmptyTitle>This record is outside your access</EmptyTitle>
          <EmptyDescription>
            In an emergency you can open it for {BREAK_GLASS_MINUTES} minutes. You'll need to give a reason, and the Executive Director is alerted right away.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="flex-row flex-wrap justify-center">
          <Button size="sm" variant="ghost" onClick={() => navigate("/residents")} className="cursor-pointer">Back to residents</Button>
          <Button size="sm" variant="destructive" onClick={() => setOpen(true)} className="cursor-pointer">
            <Siren className="size-4" />Request emergency access
          </Button>
        </EmptyContent>
      </Empty>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Emergency access</DialogTitle>
            <DialogDescription>
              This is logged as a high-priority event and the Executive Director is notified. Only use it when a resident's care depends on it.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="bg-reason">Reason</Label>
            <Textarea id="bg-reason" rows={4} value={reason} maxLength={MAX_REASON_LENGTH} onChange={(e) => setReason(e.target.value)}
              placeholder="Resident fell in the hallway; need allergies and code status before EMS arrives" />
            <p className="text-xs text-muted-foreground">At least {MIN_REASON_LENGTH} characters.</p>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)} className="cursor-pointer">Cancel</Button>
            <Button variant="destructive" onClick={submit} disabled={saving || !!problem} className="cursor-pointer">
              {saving && <Spinner />}Open record
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Reminds the viewer they're inside a record on emergency access, and until when. */
export function EmergencyAccessBanner({ until }: { until: string }) {
  return (
    <StatusBanner tone="warning" className="no-print rounded-none border-x-0 border-t-0">
      Emergency access, logged and reported. Ends at {format(new Date(until), "h:mm a")}.
    </StatusBanner>
  );
}
