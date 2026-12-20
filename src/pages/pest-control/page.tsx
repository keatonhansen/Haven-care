import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { AlertTriangle, Bug, CalendarCheck, Plus } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { EXPIRY_WARNING_DAYS, licenseStatus } from "@/convex/pestControlLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import CommunityPicker from "@/components/community-picker.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import ProviderCard from "./_components/provider-card.tsx";
import ProviderDialog from "./_components/provider-dialog.tsx";
import VisitDialog from "./_components/visit-dialog.tsx";
import VisitLog from "./_components/visit-log.tsx";
import { localToday } from "./_lib/pest.ts";

type Editing = { provider: Doc<"pest_providers"> | null } | null;

/** Warns when no provider has a current license, or some are expiring. */
function LicenseAlert({ providers, today }: { providers: Doc<"pest_providers">[]; today: string }) {
  const statuses = providers.map((p) => ({ p, s: licenseStatus(p.licenseExpires, today) }));
  const current = statuses.filter((x) => x.s.level !== "expired");
  const expiring = statuses.filter((x) => x.s.level === "expiring");
  const expired = statuses.filter((x) => x.s.level === "expired");
  if (providers.length > 0 && current.length > 0 && expiring.length === 0 && expired.length === 0) return null;
  const message = providers.length === 0
    ? "No provider is on file. Add the licensed contractor or certified employee who runs your program."
    : current.length === 0
      ? "No provider has a current license. Services must be done by a licensed contractor or certified employee."
      : [
          expired.length > 0 && `${expired.map((x) => x.p.company ?? x.p.name).join(", ")} expired`,
          expiring.length > 0 && `${expiring.map((x) => x.p.company ?? x.p.name).join(", ")} expire${expiring.length === 1 ? "s" : ""} within ${EXPIRY_WARNING_DAYS} days`,
        ].filter(Boolean).join(". ") + ". Get an updated copy for your records.";
  const severe = providers.length === 0 || current.length === 0;
  return (
    <div className={severe
      ? "flex gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"
      : "flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"}>
      <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
      <p className="text-pretty">{message}</p>
    </div>
  );
}

function PestInner() {
  const { homeId, choose } = useHomeCommunity();
  const [today] = useState(localToday);
  const [editing, setEditing] = useState<Editing>(null);
  const [logging, setLogging] = useState(false);
  const data = useQuery(api.pestControl.overview, { locationId: homeId });

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start gap-3">
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-bold flex items-center gap-2"><Bug className="w-6 h-6 text-primary" />Pest Control</h1>
          <p className="text-sm text-muted-foreground mt-1 max-w-2xl text-pretty">
            Your pest control program (R432-270-25(3)): who runs it, their license, and every service visit.
          </p>
        </div>
        <CommunityPicker value={data?.locationId ?? homeId ?? null} onChange={choose} />
      </div>

      {data === undefined ? (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">{Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-36" />)}</div>
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}
        </div>
      ) : data === null || !data.locationId ? (
        <p className="text-sm text-muted-foreground">Pick a community to see its pest control program.</p>
      ) : (
        <>
          <LicenseAlert providers={data.providers} today={today} />

          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold flex-1">Providers</h2>
              {data.canEdit && (
                <Button size="sm" variant="secondary" onClick={() => setEditing({ provider: null })} className="cursor-pointer"><Plus className="w-4 h-4" />Add provider</Button>
              )}
            </div>
            {data.providers.length === 0 ? (
              <Empty className="border rounded-xl">
                <EmptyHeader>
                  <EmptyMedia variant="icon"><Bug /></EmptyMedia>
                  <EmptyTitle>No providers yet</EmptyTitle>
                  <EmptyDescription>{data.canEdit ? "Add your pest control company or certified employee." : "Maintenance staff can add your provider."}</EmptyDescription>
                </EmptyHeader>
                {data.canEdit && <EmptyContent><Button size="sm" onClick={() => setEditing({ provider: null })} className="cursor-pointer">Add provider</Button></EmptyContent>}
              </Empty>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {data.providers.map((p) => (
                  <ProviderCard key={p._id} provider={p} today={today} canEdit={data.canEdit} onEdit={() => setEditing({ provider: p })} />
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold flex-1">Service log</h2>
              <Button asChild size="sm" variant="ghost" className="cursor-pointer">
                <Link to="/maintenance-schedule"><CalendarCheck className="w-4 h-4" />PM Schedule</Link>
              </Button>
              <Button size="sm" onClick={() => setLogging(true)} className="cursor-pointer"><Plus className="w-4 h-4" />Log visit</Button>
            </div>
            <VisitLog locationId={data.locationId} onLog={() => setLogging(true)} />
          </section>

          {editing && <ProviderDialog locationId={data.locationId} provider={editing.provider} onClose={() => setEditing(null)} />}
          {logging && <VisitDialog locationId={data.locationId} providers={data.providers} onClose={() => setLogging(false)} />}
        </>
      )}
    </div>
  );
}

export default function PestControlPage() {
  return (
    <>
      <AuthLoading><div className="p-6 max-w-5xl mx-auto"><Skeleton className="h-64 w-full" /></div></AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <p className="text-muted-foreground">Sign in to view the pest control program.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated><PestInner /></Authenticated>
    </>
  );
}
