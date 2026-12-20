import { useQuery } from "convex/react";
import { format, parseISO } from "date-fns";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { formatCents } from "@/convex/chargeLogic.ts";
import { Skeleton } from "@/components/ui/skeleton.tsx";

/** Line items for the extras billed on one invoice. */
export default function InvoiceExtras({ invoiceId }: { invoiceId: Id<"invoices"> }) {
  const rows = useQuery(api.charges.listForInvoice, { invoiceId });
  if (rows === undefined) return <Skeleton className="h-10 mx-3 mb-2" />;
  if (!rows || rows.length === 0) return null;
  return (
    <div className="border-t bg-muted/40 px-3 py-2 space-y-1">
      {rows.map((r) => (
        <div key={r._id} className="flex items-baseline justify-between gap-3 text-xs">
          <span className="min-w-0 truncate">
            <span className="text-muted-foreground tabular-nums">{format(parseISO(r.serviceDate), "MMM d")}</span> {r.description}
            <span className="text-muted-foreground"> · {r.quantity} {r.unit}</span>
          </span>
          <span className="tabular-nums shrink-0">{formatCents(r.amountCents)}</span>
        </div>
      ))}
    </div>
  );
}
