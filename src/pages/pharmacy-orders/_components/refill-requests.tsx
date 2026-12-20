import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { PackageCheck, PhoneCall, RefreshCcw, UserRound, X } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { REFILL_THRESHOLD, errorMessage } from "@/lib/physician-orders.ts";

type RefillRequest = FunctionReturnType<typeof api.refills.listRequests>[number];

const STATUS_BADGE: Record<RefillRequest["status"], { label: string; className: string }> = {
  pending: { label: "Waiting on Physician", className: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  ordered: { label: "Refill Ordered", className: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300" },
  declined: { label: "Declined", className: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" },
  cancelled: { label: "Cancelled", className: "bg-muted text-muted-foreground" },
};

function RefillCard({ request }: { request: RefillRequest }) {
  const createOrder = useMutation(api.refills.createStaffRefillOrder);
  const cancel = useMutation(api.refills.cancelRequest);
  const { confirm, ConfirmDialog } = useConfirm();
  const badge = STATUS_BADGE[request.status];
  const isOpen = request.status === "pending" || request.status === "declined";

  const handleOrder = async () => {
    const ok = await confirm({
      title: "Enter refill order?",
      description: `Use this when ${request.physicianName} approved the refill by phone or fax. It goes straight to "To Fill".`,
      confirmLabel: "Create Order",
    });
    if (!ok) return;
    try {
      await createOrder({ id: request._id });
      toast.success("Refill order added to the queue");
    } catch (err) {
      toast.error(errorMessage(err, "Could not create refill order"));
    }
  };

  const handleCancel = async () => {
    const ok = await confirm({
      title: "Dismiss this refill?",
      description: "Use this if the medication is being discontinued. A new request will be made if supply runs low again.",
      confirmLabel: "Dismiss",
      destructive: true,
    });
    if (!ok) return;
    try {
      await cancel({ id: request._id });
      toast.success("Refill request dismissed");
    } catch (err) {
      toast.error(errorMessage(err, "Could not dismiss"));
    }
  };

  return (
    <Card className="py-4">
      <CardContent className="px-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-semibold truncate">{request.medicationName} <span className="font-normal text-muted-foreground">{request.dose}</span></p>
            <p className="text-sm flex items-center gap-1.5 mt-0.5">
              <UserRound className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              <span className="truncate">{request.residentName}{request.unitNumber ? ` · Unit ${request.unitNumber}` : ""}</span>
            </p>
          </div>
          <Badge className={badge.className}>{badge.label}</Badge>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <div className="rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 px-2.5 py-1 font-semibold tabular-nums">
            {request.dosesRemaining ?? request.dosesRemainingAtRequest} left
          </div>
          <p className="text-muted-foreground text-xs truncate">
            {request.physicianName} · requested {formatDistanceToNow(new Date(request.requestedAt), { addSuffix: true })}
          </p>
        </div>
        {request.status === "pending" && !request.hasPortalLink && (
          <p className="text-xs text-amber-700 dark:text-amber-400">
            This physician has no portal link, so call or fax them for the refill.
          </p>
        )}
        {request.status === "declined" && request.declinedReason && (
          <p className="text-xs text-destructive">Declined: {request.declinedReason}</p>
        )}
        {isOpen && (
          <div className="flex items-center gap-2 justify-end">
            <Button size="sm" variant="ghost" className="cursor-pointer" onClick={handleCancel}>
              <X className="w-3.5 h-3.5 mr-1" /> Dismiss
            </Button>
            <Button size="sm" variant="secondary" className="cursor-pointer" onClick={handleOrder}>
              <PhoneCall className="w-3.5 h-3.5 mr-1" /> Approved by Phone
            </Button>
          </div>
        )}
      </CardContent>
      {ConfirmDialog}
    </Card>
  );
}

export default function RefillRequests() {
  const requests = useQuery(api.refills.listRequests, {});

  if (requests === undefined) {
    return <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-40 w-full" />)}</div>;
  }
  if (requests.length === 0) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon"><RefreshCcw /></EmptyMedia>
          <EmptyTitle>No refills needed</EmptyTitle>
          <EmptyDescription>
            When a medication drops to {REFILL_THRESHOLD} doses, a refill request is sent to the prescribing physician and shows up here.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const open = requests.filter((r) => r.status !== "ordered");
  const done = requests.filter((r) => r.status === "ordered");
  return (
    <div className="space-y-6">
      {open.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {open.map((r) => <RefillCard key={r._id} request={r} />)}
        </div>
      )}
      {done.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-medium text-muted-foreground flex items-center gap-1.5"><PackageCheck className="w-4 h-4" /> Recently ordered</h3>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {done.map((r) => <RefillCard key={r._id} request={r} />)}
          </div>
        </div>
      )}
    </div>
  );
}
