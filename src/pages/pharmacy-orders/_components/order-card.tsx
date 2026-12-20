import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { format } from "date-fns";
import { toast } from "sonner";
import { FileText, Link2, Phone, RefreshCcw, Send, UserRound } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { ROUTE_LABELS, STATUS_META, errorMessage } from "@/lib/physician-orders.ts";

export type QueueOrder = FunctionReturnType<typeof api.physicianOrders.listOrders>[number];

type Props = {
  order: QueueOrder;
  onMatch: () => void;
  onDeliver: () => void;
  onReject: () => void;
};

export default function OrderCard({ order, onMatch, onDeliver, onReject }: Props) {
  const markFilled = useMutation(api.physicianOrders.markFilled);
  const meta = STATUS_META[order.status];
  const isOpen = order.status !== "delivered" && order.status !== "rejected";

  const handleFill = async () => {
    try {
      await markFilled({ id: order._id });
      toast.success("Order marked as filled");
    } catch (err) {
      toast.error(errorMessage(err, "Could not mark filled"));
    }
  };

  return (
    <Card className="py-4">
      <CardContent className="px-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-semibold truncate">{order.medicationName} <span className="font-normal text-muted-foreground">{order.dose}</span></p>
            <p className="text-xs text-muted-foreground">
              {ROUTE_LABELS[order.route]} · {order.type === "prn" ? "PRN · " : ""}{order.frequency}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1 shrink-0">
            <Badge className={meta.className}>{meta.label}</Badge>
            {order.refillOfMedicationId && (
              <Badge variant="secondary" className="gap-1"><RefreshCcw className="w-3 h-3" /> Refill</Badge>
            )}
            {order.status === "processing" && order.sentToPharmacyAt && (
              <Badge variant="secondary" className="gap-1"><Send className="w-3 h-3" /> Sent {format(new Date(order.sentToPharmacyAt), "MMM d")}</Badge>
            )}
          </div>
        </div>

        <div className="text-sm space-y-1">
          <p className="flex items-center gap-1.5">
            <UserRound className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            {order.residentName ? (
              <span className="truncate">{order.residentName}{order.unitNumber ? ` · Unit ${order.unitNumber}` : ""}</span>
            ) : (
              <span className="truncate text-amber-700 dark:text-amber-400">
                Unmatched: {order.residentFirstName} {order.residentLastName}{order.residentDob ? ` (DOB ${order.residentDob})` : ""}
              </span>
            )}
          </p>
          <p className="flex items-center gap-1.5 text-muted-foreground">
            {order.source === "portal" ? <Link2 className="w-3.5 h-3.5 shrink-0" /> : <Phone className="w-3.5 h-3.5 shrink-0" />}
            <span className="truncate">
              {order.physicianName}{order.physicianPractice ? `, ${order.physicianPractice}` : ""} · {format(new Date(order.submittedAt), "MMM d, h:mm a")}
            </span>
          </p>
        </div>

        {(order.instructions || order.quantity || order.refills !== undefined) && (
          <div className="text-xs bg-muted/60 rounded-md p-2 space-y-0.5">
            {order.instructions && <p>{order.instructions}</p>}
            {(order.quantity || order.refills !== undefined) && (
              <p className="text-muted-foreground">
                {order.quantity ? `Qty: ${order.quantity}` : ""}{order.quantity && order.refills !== undefined ? " · " : ""}
                {order.refills !== undefined ? `Refills: ${order.refills}` : ""}
              </p>
            )}
          </div>
        )}

        {order.status === "rejected" && order.rejectedReason && (
          <p className="text-xs text-destructive">Reason: {order.rejectedReason}</p>
        )}
        {order.status === "delivered" && order.deliveredAt && (
          <p className="text-xs text-muted-foreground">Delivered {format(new Date(order.deliveredAt), "MMM d, h:mm a")}</p>
        )}

        <div className="flex items-center gap-2 flex-wrap">
          {order.orderFileUrl && (
            <Button asChild size="sm" variant="ghost" className="cursor-pointer">
              <a href={order.orderFileUrl} target="_blank" rel="noreferrer">
                <FileText className="w-3.5 h-3.5 mr-1" /> {order.orderFileName ?? "Signed order"}
              </a>
            </Button>
          )}
          {isOpen && (
            <div className="flex items-center gap-2 ml-auto">
              {order.status !== "filled" && (
                <Button size="sm" variant="ghost" className="cursor-pointer text-destructive" onClick={onReject}>Reject</Button>
              )}
              {order.status === "received" && <Button size="sm" className="cursor-pointer" onClick={onMatch}>Match Resident</Button>}
              {order.status === "processing" && (
                <>
                  <Button size="sm" variant="secondary" className="cursor-pointer" onClick={onMatch}>Change</Button>
                  <Button size="sm" className="cursor-pointer" onClick={handleFill}>Mark Filled</Button>
                </>
              )}
              {order.status === "filled" && <Button size="sm" className="cursor-pointer" onClick={onDeliver}>Mark Delivered</Button>}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
