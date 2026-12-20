import { useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { Wrench } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { WALKER_LABELS } from "@/convex/walkthroughLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { dayLabel } from "@/pages/time-clock/_lib/format.ts";

const ORDER_STATUS: Record<string, string> = { open: "Open", in_progress: "In progress", completed: "Done", cancelled: "Cancelled" };

export default function WalkDetail({ id, onClose }: { id: Id<"walkthroughs">; onClose: () => void }) {
  const walk = useQuery(api.walkthroughs.get, { id });
  const problems = walk?.results.filter((r) => r.status === "issue") ?? [];
  const ok = walk?.results.filter((r) => r.status === "ok").length ?? 0;
  const na = walk?.results.filter((r) => r.status === "na").length ?? 0;

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full sm:max-w-md overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{walk ? `${dayLabel(walk.walkDate)} walkthrough` : "Walkthrough"}</SheetTitle>
          <SheetDescription>{walk ? `${WALKER_LABELS[walk.walker]} · ${walk.walkedByName}` : " "}</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-6 space-y-4">
          {walk === undefined ? (
            <Skeleton className="h-40 w-full" />
          ) : walk === null ? (
            <p className="text-sm text-muted-foreground">This walkthrough isn't available.</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2 text-xs">
                <Badge variant="secondary">{ok} OK</Badge>
                <Badge variant={problems.length ? "destructive" : "secondary"}>{problems.length} problem{problems.length === 1 ? "" : "s"}</Badge>
                {na > 0 && <Badge variant="outline">{na} N/A</Badge>}
              </div>
              {problems.length === 0 ? (
                <p className="text-sm text-muted-foreground">No problems found.</p>
              ) : (
                <div className="space-y-2">
                  {problems.map((p) => (
                    <div key={p.key} className="rounded-xl border p-3 space-y-2">
                      <p className="text-xs text-muted-foreground">{p.area}</p>
                      <p className="text-sm font-medium">{p.label}</p>
                      {p.note && <p className="text-sm">{p.note}</p>}
                      {p.photoUrl && <img src={p.photoUrl} alt={p.label} className="rounded-lg max-h-56 w-full object-cover" />}
                      {p.workOrder && (
                        <Link to="/work-orders" className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline cursor-pointer">
                          <Wrench className="w-3.5 h-3.5" />Work order · {ORDER_STATUS[p.workOrder.status] ?? p.workOrder.status}
                        </Link>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {walk.notes && <p className="text-sm italic text-muted-foreground">{walk.notes}</p>}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
