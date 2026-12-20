import { useState } from "react";
import { useQuery } from "convex/react";
import { FlaskConical, Plus } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import LabItem from "@/components/labs/lab-item.tsx";
import OrderLabDialog from "@/components/labs/order-lab-dialog.tsx";
import { localToday } from "@/lib/day.ts";

const SHOW_FIRST = 5;

/** A resident's lab orders and results on the Medical tab. Hidden for staff without lab access. */
export default function ResidentLabsCard({ leadId }: { leadId: Id<"leads"> }) {
  const view = useQuery(api.labs.forResident, { leadId });
  const [ordering, setOrdering] = useState(false);
  const [showAll, setShowAll] = useState(false);

  if (view === undefined) return <Skeleton className="h-32 w-full" />;
  if (view === null) return null;

  const today = localToday();
  const shown = showAll ? view.labs : view.labs.slice(0, SHOW_FIRST);
  return (
    <Card>
      <CardHeader className="pb-2 flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-sm flex items-center gap-2"><FlaskConical className="w-4 h-4" /> Lab Results</CardTitle>
        {view.canEdit && (
          <Button size="sm" variant="secondary" onClick={() => setOrdering(true)} className="cursor-pointer"><Plus className="w-4 h-4" />Order lab</Button>
        )}
      </CardHeader>
      <CardContent className="space-y-2">
        {view.labs.length === 0 ? (
          <p className="text-sm text-muted-foreground">No labs recorded yet.</p>
        ) : (
          shown.map((l) => <LabItem key={l._id} lab={l} today={today} canEdit={view.canEdit} canReview={view.canReview} />)
        )}
        {view.labs.length > SHOW_FIRST && (
          <Button size="sm" variant="ghost" onClick={() => setShowAll((s) => !s)} className="cursor-pointer -ml-2">
            {showAll ? "Show fewer" : `Show all ${view.labs.length}`}
          </Button>
        )}
      </CardContent>
      {ordering && <OrderLabDialog leadId={leadId} physicianOrders={view.physicianOrders} onClose={() => setOrdering(false)} />}
    </Card>
  );
}
