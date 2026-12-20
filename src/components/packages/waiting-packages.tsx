import { useState } from "react";
import { PackageCheck, PackageOpen } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import HandoffDialog from "./handoff-dialog.tsx";
import PackageRow from "./package-row.tsx";
import { groupByResident, type PackageItem, type ResidentGroup } from "./package-format.ts";

type Props = { items: PackageItem[]; canDelete: boolean; onReceive?: () => void };

/** Everything waiting at the desk, grouped by resident, with a hand-off button per resident. */
export default function WaitingPackages({ items, canDelete, onReceive }: Props) {
  const [handing, setHanding] = useState<ResidentGroup | null>(null);
  // Fixed per render so "days waiting" is consistent across rows.
  const [now] = useState(() => Date.now());
  const groups = groupByResident(items);

  if (groups.length === 0) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon"><PackageOpen /></EmptyMedia>
          <EmptyTitle>Nothing waiting</EmptyTitle>
          <EmptyDescription>Packages and mail logged at the desk show here until they're handed off.</EmptyDescription>
        </EmptyHeader>
        {onReceive && <EmptyContent><Button size="sm" onClick={onReceive} className="cursor-pointer">Log a package</Button></EmptyContent>}
      </Empty>
    );
  }

  return (
    <div className="space-y-3">
      {groups.map((g) => (
        <section key={g.leadId} className="rounded-xl border bg-muted/30 p-3 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex-1 min-w-0">
              <p className="font-semibold truncate">{g.residentName}</p>
              <p className="text-xs text-muted-foreground">
                {g.unitNumber ? `Apt ${g.unitNumber} · ` : ""}{g.items.length} item{g.items.length === 1 ? "" : "s"} waiting
              </p>
            </div>
            <Button size="sm" onClick={() => setHanding(g)} className="cursor-pointer"><PackageCheck className="w-4 h-4" />Hand off</Button>
          </div>
          <div className="space-y-2">
            {g.items.map((item) => <PackageRow key={item._id} item={item} canDelete={canDelete} now={now} />)}
          </div>
        </section>
      ))}
      {handing && <HandoffDialog key={handing.leadId} group={handing} onClose={() => setHanding(null)} />}
    </div>
  );
}
