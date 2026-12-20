import { useEffect, useRef, useState } from "react";
import { useAction, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { useSearchParams } from "react-router-dom";
import { format, parseISO } from "date-fns";
import { CheckCircle2, CreditCard, Loader2, Receipt, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { formatCents } from "@/convex/chargeLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";

const money = (dollars: number) => formatCents(Math.round(dollars * 100));
const day = (d: string | null) => (d ? format(parseISO(d), "MMM d, yyyy") : "");

const STATUS: Record<string, { label: string; variant: "default" | "secondary" | "destructive" }> = {
  sent: { label: "Due", variant: "secondary" },
  overdue: { label: "Past due", variant: "destructive" },
  paid: { label: "Paid", variant: "default" },
};

function errorText(err: unknown, fallback: string) {
  return err instanceof ConvexError && typeof err.data?.message === "string" ? err.data.message : fallback;
}

export default function FamilyStatement({ leadId }: { leadId: Id<"leads"> }) {
  const data = useQuery(api.familyPayments.statement, { leadId });
  const startCheckout = useAction(api.familyPaymentsActions.startCheckout);
  const refresh = useAction(api.familyPaymentsActions.refreshMyPayments);
  const [searchParams] = useSearchParams();
  const [paying, setPaying] = useState<Id<"invoices"> | null>(null);
  const refreshed = useRef(false);

  // Coming back from checkout: confirm the payment with the processor right away
  const returned = searchParams.get("paid") === "1";
  useEffect(() => {
    if (!returned || refreshed.current) return;
    refreshed.current = true;
    refresh({ leadId }).catch(() => {/* scheduled checks will catch up */});
  }, [returned, refresh, leadId]);

  const pay = async (invoiceId: Id<"invoices">) => {
    setPaying(invoiceId);
    try {
      const { url } = await startCheckout({
        invoiceId,
        successUrl: `${window.location.origin}/family-portal?paid=1`,
        cancelUrl: window.location.href,
      });
      window.open(url, "_blank");
      toast.success("Secure checkout opened in a new tab");
    } catch (err) {
      toast.error(errorText(err, "Couldn't start the payment. Please try again."));
    } finally {
      setPaying(null);
    }
  };

  if (data === undefined) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-24 w-full" />
        {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}
      </div>
    );
  }
  if (data === null) return null;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border bg-primary/5 p-4 flex items-center justify-between gap-3 flex-wrap">
        <div>
          <p className="text-xs text-muted-foreground">Current balance</p>
          <p className="text-3xl font-bold tracking-tight">{formatCents(data.balanceCents)}</p>
        </div>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground max-w-56">
          <ShieldCheck className="w-4 h-4 text-primary shrink-0" />
          Card details go straight to our secure payment processor. We never see them.
        </p>
      </div>

      {returned && (
        <p className="rounded-lg border bg-card p-3 text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />
          Thanks! Your statement updates here as soon as the payment clears.
        </p>
      )}

      {data.invoices.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><Receipt /></EmptyMedia>
            <EmptyTitle>No statements yet</EmptyTitle>
            <EmptyDescription>Monthly statements will appear here once the business office sends them.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-2">
          {data.invoices.map((inv) => {
            const s = STATUS[inv.status] ?? STATUS.sent;
            const lines = [
              { label: "Apartment", amount: inv.roomCharge },
              { label: "Care", amount: inv.careCharge },
              { label: inv.otherLabel ?? "Other", amount: inv.otherCharge },
              { label: "Extra services", amount: inv.extrasCharge },
            ].filter((l) => l.amount > 0);
            return (
              <div key={inv._id} className="rounded-xl border bg-card p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-sm">{day(inv.periodStart)} to {day(inv.periodEnd)}</p>
                    <p className="text-xs text-muted-foreground">
                      {inv.invoiceNumber}
                      {inv.status === "paid"
                        ? ` · Paid ${day(inv.paidDate)}${inv.paidOnline ? " online" : ""}`
                        : inv.dueDate ? ` · Due ${day(inv.dueDate)}` : ""}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-semibold">{money(inv.totalAmount)}</p>
                    <Badge variant={s.variant} className="mt-1 text-[10px]">{s.label}</Badge>
                  </div>
                </div>
                {lines.length > 0 && (
                  <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
                    {lines.map((l) => (
                      <div key={l.label} className="flex justify-between gap-2">
                        <span className="truncate">{l.label}</span><span>{money(l.amount)}</span>
                      </div>
                    ))}
                  </div>
                )}
                {inv.status !== "paid" && (
                  inv.processing ? (
                    <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Payment in progress. This can take a few minutes.
                    </p>
                  ) : inv.blocker ? (
                    <p className="text-xs text-muted-foreground">{inv.blocker}</p>
                  ) : (
                    <Button size="sm" className="gap-1.5 cursor-pointer w-full sm:w-auto" disabled={paying !== null} onClick={() => pay(inv._id)}>
                      {paying === inv._id ? <Loader2 className="w-4 h-4 animate-spin" /> : <CreditCard className="w-4 h-4" />}
                      Pay {money(inv.totalAmount)}
                    </Button>
                  )
                )}
              </div>
            );
          })}
        </div>
      )}

      {data.payments.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-sm font-medium">Your online payments</p>
          {data.payments.map((p) => (
            <div key={p._id} className="flex justify-between text-xs text-muted-foreground border-b last:border-0 py-1.5">
              <span>{p.paidAt ? format(new Date(p.paidAt), "MMM d, yyyy") : ""} · {p.invoiceNumber}</span>
              <span className="font-medium text-foreground">{formatCents(p.amountCents)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
