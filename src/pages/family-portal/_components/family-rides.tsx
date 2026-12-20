import { useQuery } from "convex/react";
import { format } from "date-fns";
import { Accessibility, Bus, Users } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";

const STATUS_TEXT: Record<string, string> = {
  scheduled: "Scheduled",
  en_route: "On the way",
  arrived: "At destination",
  returned: "Back home",
};

/** Family view of a resident's upcoming rides. Renders nothing when there are none. */
export default function FamilyRides({ leadId }: { leadId: Id<"leads"> }) {
  const rides = useQuery(api.familyPortal.familyUpcomingRides, { leadId });

  if (rides === undefined) return <Skeleton className="h-16 w-full" />;
  if (rides.length === 0) return null;

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold flex items-center gap-1.5">
        <Bus className="w-4 h-4 text-primary" />Upcoming rides
      </h3>
      {rides.map((r) => (
        <Card key={r._id} className="py-0">
          <CardContent className="py-3 flex items-start gap-3">
            <div className="rounded-full bg-primary/10 p-2 shrink-0">
              <Bus className="w-4 h-4 text-primary" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-medium text-sm break-words">{r.destination}</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Pickup {format(new Date(r.pickupTime), "EEEE, MMMM d · h:mm a")}
                {r.returnTime && ` · back around ${format(new Date(r.returnTime), "h:mm a")}`}
              </p>
              {(r.wheelchairVan || r.escortNeeded) && (
                <p className="text-xs text-muted-foreground mt-1 flex items-center gap-3">
                  {r.wheelchairVan && <span className="flex items-center gap-1"><Accessibility className="w-3 h-3" />Wheelchair van</span>}
                  {r.escortNeeded && <span className="flex items-center gap-1"><Users className="w-3 h-3" />Staff escort</span>}
                </p>
              )}
            </div>
            <Badge variant="secondary" className="shrink-0">{STATUS_TEXT[r.status] ?? r.status}</Badge>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
