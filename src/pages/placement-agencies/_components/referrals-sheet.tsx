import { useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { format } from "date-fns";
import { Users } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import FeePaidControl from "@/components/placement/fee-paid-control.tsx";
import { displayDate } from "@/lib/day.ts";
import { cn } from "@/lib/utils.ts";
import { STAGE_COLORS, stageLabel } from "@/pages/leads/[id]/_lib/profile-labels.ts";
import type { Agency } from "./agency-dialog.tsx";

type Props = { agency: Agency | null; locationId: Id<"locations">; canEdit: boolean; onClose: () => void };

/** Everyone an agency referred to this community, and whether each move-in's fee is paid. */
export default function ReferralsSheet({ agency, locationId, canEdit, onClose }: Props) {
  const rows = useQuery(api.placementAgencies.referrals, agency ? { agencyId: agency._id, locationId } : "skip");
  return (
    <Sheet open={!!agency} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full sm:max-w-lg overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{agency?.name} referrals</SheetTitle>
          <SheetDescription>{agency?.feeLabel}{agency?.paymentTerms ? ` · ${agency.paymentTerms}` : ""}</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-6 space-y-2">
          {rows === undefined ? (
            Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)
          ) : !rows || rows.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon"><Users /></EmptyMedia>
                <EmptyTitle>No referrals yet</EmptyTitle>
                <EmptyDescription>Pick this agency as the referral source when you add a lead, or on a lead's record.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            rows.map((r) => (
              <div key={r.leadId} className="rounded-lg border bg-card p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Link to={`/leads/${r.leadId}`} className="font-medium text-sm hover:text-primary hover:underline truncate cursor-pointer">{r.name}</Link>
                  <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium", r.lost ? "bg-slate-200 text-slate-800" : STAGE_COLORS[r.stage])}>
                    {r.lost ? "Lost" : stageLabel(r.stage)}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Referred {format(new Date(r.referredAt), "MMM d, yyyy")}
                  {r.advisor && ` · Advisor ${r.advisor}`}
                  {r.moveInDate && ` · Moved in ${displayDate(r.moveInDate)}`}
                </p>
                <FeePaidControl leadId={r.leadId} paidOn={r.feePaidOn} owed={r.feeOwed} canEdit={canEdit} />
              </div>
            ))
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
