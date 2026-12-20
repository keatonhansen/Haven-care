import { useQuery } from "convex/react";
import { useNavigate } from "react-router-dom";
import { format, parseISO } from "date-fns";
import { ChevronRight, ShoppingBag } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { formatCents } from "@/convex/chargeLogic.ts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";

/** Residents with extras waiting to be invoiced. */
export default function UnbilledCharges({ locationId }: { locationId?: Id<"locations"> }) {
  const data = useQuery(api.charges.listUnbilledByResident, { locationId });
  const navigate = useNavigate();
  if (data === undefined) return <Skeleton className="h-48 w-full rounded-xl" />;
  if (data === null) return null;

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base flex items-center gap-2"><ShoppingBag className="w-4 h-4 text-primary" />Extras not yet invoiced</CardTitle>
          <span className="text-sm font-semibold tabular-nums">{formatCents(data.totalCents)}</span>
        </div>
      </CardHeader>
      <CardContent>
        {data.residents.length === 0 ? (
          <Empty className="py-6">
            <EmptyHeader>
              <EmptyMedia variant="icon"><ShoppingBag /></EmptyMedia>
              <EmptyTitle className="text-sm">All caught up</EmptyTitle>
              <EmptyDescription>Charges staff post on a resident&apos;s Billing tab show up here until they&apos;re invoiced.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="rounded-lg border divide-y">
            {data.residents.map((r) => (
              <button
                key={r.leadId}
                type="button"
                onClick={() => navigate(`/leads/${r.leadId}?tab=billing`)}
                className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-accent/40 transition-colors cursor-pointer"
              >
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{r.name}{r.unitNumber && <span className="font-normal text-muted-foreground"> · Unit {r.unitNumber}</span>}</p>
                  <p className="text-xs text-muted-foreground">{r.count} charge{r.count === 1 ? "" : "s"} since {format(parseISO(r.oldest), "MMM d")}</p>
                </div>
                <span className="text-sm font-semibold tabular-nums">{formatCents(r.totalCents)}</span>
                <ChevronRight className="w-4 h-4 text-muted-foreground" />
              </button>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
