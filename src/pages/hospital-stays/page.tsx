import { useState } from "react";
import { Authenticated, useQuery } from "convex/react";
import { ClipboardCheck, DoorOpen, Hospital, Plus, UserCheck } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import CommunityPicker from "@/components/community-picker.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import LeaveCard from "./_components/leave-card.tsx";
import LeaveDialog from "./_components/leave-dialog.tsx";
import LeaveHistory from "./_components/leave-history.tsx";
import HospitalTrend from "./_components/hospital-trend.tsx";
import { usePermissions } from "@/hooks/use-permissions.ts";

type DialogState = { mode: "new" } | { mode: "edit"; row: Doc<"resident_leaves"> } | null;

function Stat({ icon: Icon, label, value, tone }: { icon: typeof Hospital; label: string; value: number; tone?: "amber" }) {
  return (
    <div className="rounded-xl border bg-card p-3">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Icon className="w-3.5 h-3.5" />{label}</p>
      <p className={tone === "amber" && value > 0 ? "text-lg font-semibold tabular-nums text-amber-800" : "text-lg font-semibold tabular-nums"}>{value}</p>
    </div>
  );
}

function HospitalStaysInner() {
  const { me, homeId, choose } = useHomeCommunity();
  const perms = usePermissions();
  const canView = perms.can("hospital_stays", "edit");
  const [nowIso] = useState(() => new Date().toISOString());
  const data = useQuery(api.residentLeaves.overview, canView ? { locationId: homeId, nowIso } : "skip");
  const [dialog, setDialog] = useState<DialogState>(null);
  const [tab, setTab] = useState("out");

  if (me === undefined || !perms.loaded || (canView && data === undefined)) {
    return (
      <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-4">
        <Skeleton className="h-12 w-72" />
        <div className="grid gap-3 grid-cols-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16" />)}</div>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (!canView) {
    return <div className="p-6 max-w-6xl mx-auto"><p className="text-muted-foreground">Hospital stays and leaves are available to care staff, the front desk and administrators.</p></div>;
  }
  if (!data) {
    return (
      <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-4">
        <div className="flex justify-end"><CommunityPicker value={homeId ?? null} onChange={choose} /></div>
        <p className="text-sm text-muted-foreground">Pick a community to see who is out.</p>
      </div>
    );
  }
  const edit = (row: Doc<"resident_leaves">) => setDialog({ mode: "edit", row });
  const cardProps = { canCheck: data.canCheck, canDelete: data.canDelete };

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-60">
          <h1 className="text-2xl font-bold flex items-center gap-2"><Hospital className="w-6 h-6 text-primary" /> Hospital Stays &amp; Leaves</h1>
          <p className="text-sm text-muted-foreground mt-1">Who is out of the building, when they're due back, and the checks to finish when they return.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <CommunityPicker value={data.locationId} onChange={choose} />
          <Button onClick={() => setDialog({ mode: "new" })} className="cursor-pointer"><Plus className="w-4 h-4" />Mark resident out</Button>
        </div>
      </div>

      <div className="grid gap-3 grid-cols-3">
        <Stat icon={Hospital} label="In hospital or rehab" value={data.inHospital} />
        <Stat icon={DoorOpen} label="On leave" value={data.onLeave} />
        <Stat icon={ClipboardCheck} label="Return checks open" value={data.followUp.length} tone="amber" />
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <div className="-mx-1 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
          <TabsList className="w-max gap-1">
            <TabsTrigger value="out" className="cursor-pointer">Out now{data.out.length ? ` (${data.out.length})` : ""}</TabsTrigger>
            <TabsTrigger value="returns" className="cursor-pointer">Return checks{data.followUp.length ? ` (${data.followUp.length})` : ""}</TabsTrigger>
            <TabsTrigger value="history" className="cursor-pointer">All entries</TabsTrigger>
            <TabsTrigger value="rates" className="cursor-pointer">Rates</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="out" className="pt-4">
          {data.out.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon"><UserCheck /></EmptyMedia>
                <EmptyTitle>Everyone is in the building</EmptyTitle>
                <EmptyDescription>When a resident goes to the hospital or on a leave, mark them out here.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button size="sm" onClick={() => setDialog({ mode: "new" })} className="cursor-pointer"><Plus className="w-4 h-4" />Mark resident out</Button>
              </EmptyContent>
            </Empty>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {data.out.map((row) => <LeaveCard key={row._id} row={row} {...cardProps} onEdit={() => edit(row)} />)}
            </div>
          )}
        </TabsContent>
        <TabsContent value="returns" className="pt-4">
          {data.followUp.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon"><ClipboardCheck /></EmptyMedia>
                <EmptyTitle>No return checks waiting</EmptyTitle>
                <EmptyDescription>Residents who came back in the last 30 days with an unfinished checklist show here.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {data.followUp.map((row) => <LeaveCard key={row._id} row={row} {...cardProps} onEdit={() => edit(row)} />)}
            </div>
          )}
        </TabsContent>
        <TabsContent value="history" className="pt-4">
          {tab === "history" && <LeaveHistory locationId={data.locationId} {...cardProps} onEdit={edit} />}
        </TabsContent>
        <TabsContent value="rates" className="pt-4">
          {tab === "rates" && <HospitalTrend locationId={data.locationId} />}
        </TabsContent>
      </Tabs>

      {dialog && (
        <LeaveDialog
          locationId={data.locationId}
          existing={dialog.mode === "edit" ? dialog.row : undefined}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

export default function HospitalStaysPage() {
  return (
    <Authenticated>
      <HospitalStaysInner />
    </Authenticated>
  );
}
