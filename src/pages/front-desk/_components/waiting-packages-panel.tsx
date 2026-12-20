import { useState } from "react";
import { useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { ArrowRight, PackageOpen, Plus } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import ReceiveDialog from "@/components/packages/receive-dialog.tsx";
import WaitingPackages from "@/components/packages/waiting-packages.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { useFeatures } from "@/hooks/use-features.ts";

/** The front desk's list of packages and mail still waiting to be picked up. */
export default function WaitingPackagesPanel() {
  const { homeId } = useHomeCommunity();
  const packagesOn = useFeatures().isOn("packages");
  const data = useQuery(api.packageLog.waiting, packagesOn ? { locationId: homeId } : "skip");
  const [adding, setAdding] = useState(false);

  if (data === null || !packagesOn) return null; // no community, no staff role, or section off

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex-1 min-w-40 text-lg font-semibold flex items-center gap-2">
          <PackageOpen className="w-5 h-5 text-primary" />Waiting packages{data?.items.length ? ` (${data.items.length})` : ""}
        </h2>
        <Button size="sm" variant="ghost" asChild className="cursor-pointer"><Link to="/packages">History<ArrowRight className="w-4 h-4" /></Link></Button>
        {data && <Button size="sm" onClick={() => setAdding(true)} className="cursor-pointer"><Plus className="w-4 h-4" />Log package</Button>}
      </div>
      {data === undefined ? (
        <div className="space-y-2">{Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-24 w-full" />)}</div>
      ) : (
        <WaitingPackages items={data.items} canDelete={data.canDelete} onReceive={() => setAdding(true)} />
      )}
      {adding && data && <ReceiveDialog locationId={data.locationId} onClose={() => setAdding(false)} />}
    </section>
  );
}
