import { useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { Users } from "lucide-react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { displayDate } from "@/lib/day.ts";
import type { Partner } from "./partner-dialog.tsx";

type Props = { partner: Partner | null; locationId: Id<"locations">; onClose: () => void };

/** The residents one partner serves now, and the ones it served before. */
export default function ResidentsSheet({ partner, locationId, onClose }: Props) {
  const rows = useQuery(api.carePartners.residents, partner ? { partnerId: partner._id, locationId } : "skip");
  const current = rows?.filter((r) => !r.endedOn) ?? [];
  const past = rows?.filter((r) => r.endedOn) ?? [];

  return (
    <Sheet open={!!partner} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full sm:max-w-lg overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Residents {partner?.name} serves</SheetTitle>
          <SheetDescription>{partner?.typeLabel}{partner?.phone ? ` · ${partner.phone}` : ""}</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-6 space-y-4">
          {rows === undefined ? (
            Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)
          ) : !rows || rows.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon"><Users /></EmptyMedia>
                <EmptyTitle>No residents yet</EmptyTitle>
                <EmptyDescription>Link this partner from a resident's profile, under Health &gt; Medical.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <>
              <Group title={`Now (${current.length})`} rows={current} empty="No current residents." />
              {past.length > 0 && <Group title={`Before (${past.length})`} rows={past} />}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

type Row = NonNullable<FunctionReturnType<typeof api.carePartners.residents>>[number];

function Group({ title, rows, empty }: { title: string; rows: Row[]; empty?: string }) {
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
      {rows.length === 0 && empty && <p className="text-sm text-muted-foreground">{empty}</p>}
      {rows.map((r) => (
        <div key={r._id} className="rounded-lg border bg-card p-3">
          <div className="flex items-center justify-between gap-2">
            <Link to={`/residents/${r.leadId}?tab=medical`} className="font-medium text-sm hover:text-primary hover:underline truncate cursor-pointer">{r.name}</Link>
            {r.unit && <span className="shrink-0 text-xs text-muted-foreground">Apt {r.unit}</span>}
          </div>
          <p className="text-xs text-muted-foreground">
            {[r.role, r.startedOn && `Since ${displayDate(r.startedOn)}`, r.endedOn && `Ended ${displayDate(r.endedOn)}`].filter(Boolean).join(" · ") || "No details"}
          </p>
        </div>
      ))}
    </section>
  );
}
