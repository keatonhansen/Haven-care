import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { plural } from "@/lib/plural.ts";
import { FileUp, RefreshCcw } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { FunctionReturnType } from "convex/server";
import { Button } from "@/components/ui/button.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";

import { errorMessage as msg } from "@/lib/physician-orders.ts";

type Request = FunctionReturnType<typeof api.physicianPortal.listRefillRequests>[number];

function ApproveDialog({ token, request, onClose }: { token: string; request: Request | null; onClose: () => void }) {
  const approve = useMutation(api.physicianPortal.approveRefill);
  const generateUploadUrl = useMutation(api.physicianPortal.generateUploadUrl);
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const close = () => { setFile(null); onClose(); };

  const handleApprove = async () => {
    if (!request) return;
    setSaving(true);
    try {
      let orderFileStorageId: Id<"_storage"> | undefined;
      if (file) {
        const url = await generateUploadUrl({ token });
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": file.type }, body: file });
        if (!res.ok) throw new Error("Upload failed");
        orderFileStorageId = ((await res.json()) as { storageId: Id<"_storage"> }).storageId;
      }
      await approve({ token, id: request._id, orderFileStorageId, orderFileName: file?.name });
      toast.success("Refill sent to the pharmacy");
      close();
    } catch (err) {
      toast.error(msg(err, "Could not approve the refill. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={!!request} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Sign Refill Order</DialogTitle>
          <DialogDescription>
            {request?.medicationName} {request?.dose}, {request?.frequency} for {request?.residentName}. Same order as before.
          </DialogDescription>
        </DialogHeader>
        <label className="flex items-center gap-3 border-2 border-dashed rounded-lg p-4 cursor-pointer hover:bg-muted/50 transition-colors">
          <FileUp className="w-5 h-5 text-muted-foreground shrink-0" />
          <span className="text-sm text-muted-foreground truncate">{file ? file.name : "Attach signed order (optional)"}</span>
          <input
            type="file"
            accept="application/pdf,image/*"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              if (f && f.size > 10 * 1024 * 1024) { toast.error("File must be under 10 MB"); return; }
              setFile(f);
            }}
          />
        </label>
        <DialogFooter>
          <Button variant="ghost" onClick={close}>Cancel</Button>
          <Button onClick={handleApprove} disabled={saving}>{saving ? "Sending..." : "Approve Refill"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeclineDialog({ token, request, onClose }: { token: string; request: Request | null; onClose: () => void }) {
  const decline = useMutation(api.physicianPortal.declineRefill);
  const [reason, setReason] = useState("");
  const close = () => { setReason(""); onClose(); };

  const handleDecline = async () => {
    if (!request) return;
    try {
      await decline({ token, id: request._id, reason });
      toast.success("The community has been notified");
      close();
    } catch (err) {
      toast.error(msg(err, "Could not decline the refill"));
    }
  };

  return (
    <Dialog open={!!request} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Decline Refill</DialogTitle>
          <DialogDescription>{request?.medicationName} for {request?.residentName}</DialogDescription>
        </DialogHeader>
        <Textarea rows={3} placeholder="Discontinue, needs a visit first, dose change coming..." value={reason} onChange={(e) => setReason(e.target.value)} />
        <DialogFooter>
          <Button variant="ghost" onClick={close}>Cancel</Button>
          <Button variant="destructive" onClick={handleDecline} disabled={!reason.trim()}>Decline</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Pending refill requests addressed to the physician who owns this portal link */
export default function PortalRefills({ token }: { token: string }) {
  const requests = useQuery(api.physicianPortal.listRefillRequests, { token });
  const [approving, setApproving] = useState<Request | null>(null);
  const [declining, setDeclining] = useState<Request | null>(null);

  if (!requests || requests.length === 0) return null;

  return (
    <section className="bg-card border border-amber-300 dark:border-amber-800 rounded-xl p-5 space-y-4">
      <div className="flex items-center gap-2">
        <RefreshCcw className="w-4 h-4 text-amber-700 dark:text-amber-400" />
        <h2 className="font-semibold">Refills to Sign</h2>
        <span className="rounded-full bg-amber-700 text-white text-xs px-2 py-0.5 tabular-nums">{requests.length}</span>
      </div>
      <p className="text-sm text-muted-foreground">These medications are running low. Approving sends the same order back to the pharmacy.</p>
      <div className="divide-y border rounded-lg">
        {requests.map((r) => (
          <div key={r._id} className="p-3 flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="font-medium text-sm">{r.medicationName} {r.dose} <span className="text-muted-foreground font-normal">· {r.frequency}</span></p>
              <p className="text-xs text-muted-foreground">
                {r.residentName}{r.residentDob ? ` (DOB ${r.residentDob})` : ""} · {plural(r.dosesRemaining, "dose")} left · requested {formatDistanceToNow(new Date(r.requestedAt), { addSuffix: true })}
              </p>
            </div>
            <div className="flex gap-2 shrink-0">
              <Button size="sm" variant="ghost" className="cursor-pointer" onClick={() => setDeclining(r)}>Decline</Button>
              <Button size="sm" className="cursor-pointer" onClick={() => setApproving(r)}>Approve</Button>
            </div>
          </div>
        ))}
      </div>
      <ApproveDialog token={token} request={approving} onClose={() => setApproving(null)} />
      <DeclineDialog token={token} request={declining} onClose={() => setDeclining(null)} />
    </section>
  );
}
