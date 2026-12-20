import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { AlertTriangle, Bus, CalendarDays, Plus } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { VehicleRow } from "@/convex/vehicles.ts";
import { inspectionStatus, serviceStatus } from "@/convex/vehiclesLogic.ts";
import type { LogKind } from "@/convex/vehiclesLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import CommunityPicker from "@/components/community-picker.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { localToday } from "@/lib/day.ts";
import LogDialog from "./_components/log-dialog.tsx";
import TrainingSection from "./_components/training-section.tsx";
import VehicleCard from "./_components/vehicle-card.tsx";
import VehicleDialog from "./_components/vehicle-dialog.tsx";

type Editing = { vehicle: VehicleRow | null } | null;
type Logging = { vehicle: VehicleRow; kind: LogKind } | null;

/** One line per vehicle that needs attention before it drives residents. */
function AttentionBanner({ vehicles, today }: { vehicles: VehicleRow[]; today: string }) {
  const issues = vehicles.flatMap((v) => {
    if (v.lastInspection?.passed === false) return [`${v.name}: last inspection found a problem`];
    const out: string[] = [];
    const i = inspectionStatus(v.lastInspection?.date ?? null, today);
    if (i.level === "overdue") out.push(`${v.name}: ${i.text.toLowerCase()}`);
    const s = serviceStatus(v.nextDue, v.currentMiles, today);
    if (s?.level === "overdue") out.push(`${v.name}: ${s.text.toLowerCase()}`);
    return out;
  });
  if (issues.length === 0) return null;
  return (
    <div className="flex gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
      <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
      <ul className="space-y-0.5">{issues.map((t) => <li key={t}>{t}</li>)}</ul>
    </div>
  );
}

function VehiclesInner() {
  const { homeId, choose } = useHomeCommunity();
  const [today] = useState(localToday);
  const [editing, setEditing] = useState<Editing>(null);
  const [logging, setLogging] = useState<Logging>(null);
  const data = useQuery(api.vehicles.overview, { locationId: homeId });

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start gap-3">
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-bold flex items-center gap-2"><Bus className="w-6 h-6 text-primary" />Vehicles</h1>
          <p className="text-sm text-muted-foreground mt-1 max-w-2xl text-pretty">
            Vehicles used to drive residents. Inspect each one weekly, log service on the manufacturer's schedule, and keep driver training approved.
          </p>
        </div>
        <CommunityPicker value={data?.locationId ?? homeId ?? null} onChange={choose} />
      </div>

      {data === undefined ? (
        <div className="grid gap-3 sm:grid-cols-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-44" />)}</div>
      ) : data === null || !data.locationId ? (
        <p className="text-sm text-muted-foreground">Pick a community to see its vehicles.</p>
      ) : (
        <>
          <AttentionBanner vehicles={data.vehicles} today={today} />

          <section className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold flex-1">Vehicles</h2>
              <Button asChild size="sm" variant="ghost" className="cursor-pointer">
                <Link to="/transportation"><CalendarDays className="w-4 h-4" />Ride schedule</Link>
              </Button>
              {data.canEdit && (
                <Button size="sm" variant="secondary" onClick={() => setEditing({ vehicle: null })} className="cursor-pointer"><Plus className="w-4 h-4" />Add vehicle</Button>
              )}
            </div>
            {data.vehicles.length === 0 ? (
              <Empty className="border rounded-xl">
                <EmptyHeader>
                  <EmptyMedia variant="icon"><Bus /></EmptyMedia>
                  <EmptyTitle>No vehicles yet</EmptyTitle>
                  <EmptyDescription>{data.canEdit ? "Add each van or bus used to drive residents." : "Maintenance staff can add your vehicles."}</EmptyDescription>
                </EmptyHeader>
                {data.canEdit && <EmptyContent><Button size="sm" onClick={() => setEditing({ vehicle: null })} className="cursor-pointer">Add vehicle</Button></EmptyContent>}
              </Empty>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {data.vehicles.map((v) => (
                  <VehicleCard key={v._id} vehicle={v} today={today} canEdit={data.canEdit}
                    onEdit={() => setEditing({ vehicle: v })} onLog={(kind) => setLogging({ vehicle: v, kind })} />
                ))}
              </div>
            )}
          </section>

          <TrainingSection locationId={data.locationId} today={today} canEdit={data.canEdit} canApprove={data.canApprove} />

          {editing && <VehicleDialog locationId={data.locationId} vehicle={editing.vehicle} onClose={() => setEditing(null)} />}
          {logging && <LogDialog vehicle={logging.vehicle} initialKind={logging.kind} onClose={() => setLogging(null)} />}
        </>
      )}
    </div>
  );
}

export default function VehiclesPage() {
  return (
    <>
      <AuthLoading><div className="p-6 max-w-5xl mx-auto"><Skeleton className="h-64 w-full" /></div></AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <p className="text-muted-foreground">Sign in to view vehicles.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated><VehiclesInner /></Authenticated>
    </>
  );
}
