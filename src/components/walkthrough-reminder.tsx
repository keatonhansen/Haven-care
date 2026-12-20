import { useQuery } from "convex/react";
import { Footprints } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { WALKER_LABELS } from "@/convex/walkthroughLogic.ts";
import { usePermissions } from "@/hooks/use-permissions.ts";
import { todayLocal } from "@/pages/time-clock/_lib/format.ts";
import { StatusBanner } from "@/components/status-badge.tsx";

/** Dashboard nudge for whoever walks the building: shows only when this Monday/Friday walk is still due. */
export default function WalkthroughReminder({ locationId }: { locationId: Id<"locations"> | undefined }) {
  const { can } = usePermissions();
  const canWalk = can("walkthroughs", "edit");
  const data = useQuery(api.walkthroughs.overview, canWalk ? { locationId, today: todayLocal() } : "skip");
  if (!data?.allowed || !data.locationId) return null;
  const due = data.statuses.filter((s) => !s.doneThisPeriod);
  if (due.length === 0) return null;
  return (
    <StatusBanner tone="warning" icon={Footprints} to="/walkthroughs" action="Start">
      <span className="font-semibold">{due[0].periodLabel} walkthrough due</span>
      {" · "}
      {due.map((s) => WALKER_LABELS[s.walker]).join(" and ")}
    </StatusBanner>
  );
}
