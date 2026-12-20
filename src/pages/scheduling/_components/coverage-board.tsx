import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id, Doc } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription } from "@/components/ui/empty.tsx";
import { toast } from "sonner";
import { Repeat, Clock, User, CheckCircle2, XCircle, HandHelping } from "lucide-react";
import { cn } from "@/lib/utils.ts";
import { format } from "date-fns";

function formatTime(t: string): string {
  const [h, m] = t.split(":").map(Number);
  const ampm = h >= 12 ? "PM" : "AM";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${m.toString().padStart(2, "0")} ${ampm}`;
}

type SwapRequest = Doc<"shift_swap_requests"> & {
  shift: Doc<"staff_shifts"> | null;
  requestedByName: string;
  claimedByName: string | null;
};

// ─── Request Coverage Dialog (for a staff member's own shift) ──────────────

export function RequestCoverageDialog({ shift, onClose }: { shift: Doc<"staff_shifts">; onClose: () => void }) {
  const request = useMutation(api.shiftSwapRequests.request);
  const [type, setType] = useState<"coverage" | "swap">("coverage");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async () => {
    setSaving(true);
    try {
      await request({ shiftId: shift._id, type, reason: reason || undefined });
      toast.success("Coverage request posted");
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to request coverage");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Request Shift Coverage</DialogTitle></DialogHeader>
        <div className="space-y-4 py-1">
          <div className="rounded-lg border px-3 py-2 text-sm bg-muted/40">
            <p className="font-medium">{format(new Date(shift.date + "T00:00:00"), "EEEE, MMM d")}</p>
            <p className="text-xs text-muted-foreground">{formatTime(shift.startTime)} – {formatTime(shift.endTime)}</p>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium">Request Type</label>
            <Select value={type} onValueChange={(v) => setType(v as "coverage" | "swap")}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="coverage">Give away (need coverage)</SelectItem>
                <SelectItem value="swap">Swap with a coworker</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium">Reason (optional)</label>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="e.g. Doctor's appointment" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={handleSubmit} disabled={saving}>{saving ? "Posting…" : "Post Request"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Coverage Board: browse open requests, claim, admin approve ────────────

function RequestCard({ req, currentUserId, isAdmin }: { req: SwapRequest; currentUserId: Id<"users">; isAdmin: boolean }) {
  const claim = useMutation(api.shiftSwapRequests.claim);
  const unclaim = useMutation(api.shiftSwapRequests.unclaim);
  const approve = useMutation(api.shiftSwapRequests.approve);
  const deny = useMutation(api.shiftSwapRequests.deny);
  const cancel = useMutation(api.shiftSwapRequests.cancel);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<unknown>, successMsg: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(successMsg);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Action failed");
    } finally {
      setBusy(false);
    }
  };

  const isOwner = req.requestedBy === currentUserId;
  const isClaimant = req.claimedBy === currentUserId;

  return (
    <div className="rounded-xl border p-3 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <Badge variant="secondary" className="text-xs capitalize">{req.type === "coverage" ? "Needs Coverage" : "Swap"}</Badge>
            {req.status === "claimed" && <Badge className="text-xs bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">Awaiting Approval</Badge>}
          </div>
          {req.shift && (
            <p className="text-sm font-medium mt-1">
              {format(new Date(req.shift.date + "T00:00:00"), "EEE, MMM d")} · {formatTime(req.shift.startTime)}–{formatTime(req.shift.endTime)}
            </p>
          )}
          <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
            <User className="w-3 h-3" /> {req.requestedByName}
          </p>
          {req.reason && <p className="text-xs text-muted-foreground mt-1 italic">"{req.reason}"</p>}
          {req.claimedByName && (
            <p className="text-xs text-primary flex items-center gap-1 mt-1">
              <HandHelping className="w-3 h-3" /> Claimed by {req.claimedByName}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 pt-1">
        {req.status === "open" && !isOwner && (
          <Button size="sm" className="h-7 text-xs" disabled={busy} onClick={() => run(() => claim({ id: req._id }), "You claimed this shift")}>
            Claim Shift
          </Button>
        )}
        {req.status === "open" && isOwner && (
          <Button size="sm" variant="ghost" className="h-7 text-xs text-destructive" disabled={busy} onClick={() => run(() => cancel({ id: req._id }), "Request cancelled")}>
            Cancel Request
          </Button>
        )}
        {req.status === "claimed" && isClaimant && (
          <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={busy} onClick={() => run(() => unclaim({ id: req._id }), "Claim withdrawn")}>
            Withdraw Claim
          </Button>
        )}
        {req.status === "claimed" && isAdmin && (
          <>
            <Button size="sm" className="h-7 text-xs gap-1" disabled={busy} onClick={() => run(() => approve({ id: req._id }), "Shift reassigned")}>
              <CheckCircle2 className="w-3 h-3" /> Approve
            </Button>
            <Button size="sm" variant="ghost" className="h-7 text-xs gap-1 text-destructive" disabled={busy} onClick={() => run(() => deny({ id: req._id }), "Request denied")}>
              <XCircle className="w-3 h-3" /> Deny
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

export function CoverageBoard({ currentUserId, isAdmin }: { currentUserId: Id<"users">; isAdmin: boolean }) {
  const requests = useQuery(api.shiftSwapRequests.listOpen, {});
  const loading = requests === undefined;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Repeat className="w-4 h-4 text-primary" />
        <h2 className="font-semibold text-sm">Shift Coverage Board</h2>
      </div>
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">{Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>
      ) : requests.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><Clock /></EmptyMedia>
            <EmptyTitle>No open coverage requests</EmptyTitle>
            <EmptyDescription>Staff can request coverage from any shift card in the schedule below.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className={cn("grid grid-cols-1 sm:grid-cols-2 gap-2")}>
          {requests.map((r) => (
            <RequestCard key={r._id} req={r} currentUserId={currentUserId} isAdmin={isAdmin} />
          ))}
        </div>
      )}
    </div>
  );
}
