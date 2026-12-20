import { useQuery } from "convex/react";
import { useNavigate } from "react-router-dom";
import { format } from "date-fns";
import { AlertTriangle, CreditCard } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { formatCents } from "@/convex/chargeLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";

const STATUS = {
  pending: { label: "Processing", variant: "secondary" },
  paid: { label: "Paid", variant: "default" },
  expired: { label: "Not completed", variant: "secondary" },
  failed: { label: "Failed", variant: "destructive" },
} as const;

export default function OnlinePayments({ locationId }: { locationId?: Id<"locations"> }) {
  const rows = useQuery(api.familyPayments.staffList, { locationId });
  const navigate = useNavigate();

  if (rows === undefined) {
    return <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>;
  }
  if (rows === null) return <p className="text-sm text-muted-foreground text-center py-8">Only the billing office can see online payments.</p>;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Family online payments</CardTitle>
        <p className="text-xs text-muted-foreground">
          Paid statements are marked paid automatically. Turn on {"\u201C"}Statements and online payments{"\u201D"} for a family member in the resident{"\u2019"}s Family tab.
        </p>
      </CardHeader>
      <CardContent className="pb-4">
        {rows.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><CreditCard /></EmptyMedia>
              <EmptyTitle>No online payments yet</EmptyTitle>
              <EmptyDescription>Payments families make from the Family Portal will show here.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="space-y-2">
            {rows.map((p) => {
              const s = STATUS[p.status];
              return (
                <button
                  key={p._id}
                  onClick={() => navigate(`/leads/${p.leadId}`)}
                  className="w-full flex items-center gap-3 border rounded-lg px-3 py-2.5 hover:bg-accent/40 transition-colors cursor-pointer text-left"
                >
                  <CreditCard className="w-4 h-4 text-muted-foreground shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{p.residentName} · {p.invoiceNumber}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {p.payerName} · {format(new Date(p.paidAt ?? p.startedAt), "MMM d, yyyy h:mm a")}
                    </p>
                    {p.needsReview && (
                      <p className="text-xs text-destructive flex items-center gap-1 mt-0.5">
                        <AlertTriangle className="w-3 h-3" /> Statement was already closed. Apply or refund this payment.
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <Badge variant={s.variant} className="text-[10px]">{s.label}</Badge>
                    <span className="text-sm font-semibold">{formatCents(p.amountCents)}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
