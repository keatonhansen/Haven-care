import { useState } from "react";
import { Authenticated, useQuery } from "convex/react";
import { format } from "date-fns";
import { AlertTriangle, Biohazard, Pill, Plus, ShieldAlert, ShieldCheck } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { INFECTION_LABELS, OUTBREAK_WINDOW_DAYS } from "@/convex/infectionControlLogic.ts";
import CommunityPicker from "@/components/community-picker.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { todayLocal } from "@/pages/time-clock/_lib/format.ts";
import CaseCard from "./_components/case-card.tsx";
import { dayText } from "./_lib/format.ts";
import CaseDialog from "./_components/case-dialog.tsx";
import CaseHistory from "./_components/case-history.tsx";
import MonthlyReport from "./_components/monthly-report.tsx";
import { usePermissions } from "@/hooks/use-permissions.ts";

type DialogState = { mode: "new" } | { mode: "edit"; row: Doc<"infection_cases"> } | null;

function Stat({ icon: Icon, label, value, tone }: { icon: typeof Pill; label: string; value: number; tone?: "red" }) {
  return (
    <div className="rounded-xl border bg-card p-3">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Icon className="w-3.5 h-3.5" />{label}</p>
      <p className={tone === "red" && value > 0 ? "text-lg font-semibold tabular-nums text-red-700" : "text-lg font-semibold tabular-nums"}>{value}</p>
    </div>
  );
}

function InfectionControlInner() {
  const { me, homeId, choose } = useHomeCommunity();
  const perms = usePermissions();
  const canView = perms.can("infection_control", "edit");
  const canDelete = perms.can("infection_control", "manage");
  const [today] = useState(todayLocal);
  const data = useQuery(api.infectionControl.overview, canView ? { locationId: homeId, today } : "skip");
  const [dialog, setDialog] = useState<DialogState>(null);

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
    return <div className="p-6 max-w-6xl mx-auto"><p className="text-muted-foreground">The infection control log is available to clinical staff and administrators.</p></div>;
  }
  if (!data) {
    return (
      <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-4">
        <div className="flex justify-end"><CommunityPicker value={homeId ?? null} onChange={choose} /></div>
        <p className="text-sm text-muted-foreground">Pick a community to see its infection log.</p>
      </div>
    );
  }
  const edit = (row: Doc<"infection_cases">) => setDialog({ mode: "edit", row });

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-60">
          <h1 className="text-2xl font-bold flex items-center gap-2"><Biohazard className="w-6 h-6 text-primary" /> Infection Control</h1>
          <p className="text-sm text-muted-foreground mt-1">Track resident and staff infections, antibiotics and isolation, and spot outbreaks early.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <CommunityPicker value={data.locationId} onChange={choose} />
          <Button onClick={() => setDialog({ mode: "new" })} className="cursor-pointer"><Plus className="w-4 h-4" />Log infection</Button>
        </div>
      </div>

      {data.outbreaks.map((o) => (
        <div key={o.infectionType} className="flex items-start gap-3 rounded-xl border border-red-300 bg-red-50 p-4 text-red-900">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="space-y-1 text-sm">
            <p className="font-semibold">Possible {INFECTION_LABELS[o.infectionType]} outbreak</p>
            <p>
              {o.count} cases with onset in the last {OUTBREAK_WINDOW_DAYS} days ({dayText(o.firstOnset)} – {dayText(o.lastOnset)}).
              Review isolation and hand hygiene, and report clusters to the local health department as required.
            </p>
          </div>
        </div>
      ))}

      <div className="grid gap-3 grid-cols-3">
        <Stat icon={Biohazard} label="Open cases" value={data.active.length} />
        <Stat icon={ShieldAlert} label="On isolation" value={data.isolatedCount} tone="red" />
        <Stat icon={Pill} label="On antibiotics" value={data.antibioticCount} />
      </div>

      <Tabs defaultValue="active">
        <TabsList>
          <TabsTrigger value="active" className="cursor-pointer">Open cases</TabsTrigger>
          <TabsTrigger value="history" className="cursor-pointer">All cases</TabsTrigger>
          <TabsTrigger value="monthly" className="cursor-pointer">Monthly report</TabsTrigger>
        </TabsList>
        <TabsContent value="active" className="pt-4">
          {data.active.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon"><ShieldCheck /></EmptyMedia>
                <EmptyTitle>No open infections</EmptyTitle>
                <EmptyDescription>As of {format(new Date(), "MMM d")}, nobody at this community has an active infection logged.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button size="sm" onClick={() => setDialog({ mode: "new" })} className="cursor-pointer"><Plus className="w-4 h-4" />Log infection</Button>
              </EmptyContent>
            </Empty>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {data.active.map((row) => <CaseCard key={row._id} row={row} canDelete={canDelete} onEdit={() => edit(row)} />)}
            </div>
          )}
        </TabsContent>
        <TabsContent value="history" className="pt-4">
          <CaseHistory locationId={data.locationId} canDelete={canDelete} onEdit={edit} />
        </TabsContent>
        <TabsContent value="monthly" className="pt-4">
          <MonthlyReport locationId={data.locationId} />
        </TabsContent>
      </Tabs>

      {dialog && (
        <CaseDialog
          locationId={data.locationId}
          existing={dialog.mode === "edit" ? dialog.row : undefined}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

export default function InfectionControlPage() {
  return (
    <Authenticated>
      <InfectionControlInner />
    </Authenticated>
  );
}
