import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useMutation, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { BookUser, Clock, Plus, Printer, Tablet, UserRoundCheck, Users } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import { isStale } from "@/convex/visitorLogLogic.ts";
import CommunityPicker from "@/components/community-picker.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { useLinkParam } from "@/hooks/use-link-param.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import EmergencyRoster from "./_components/emergency-roster.tsx";
import SignInDialog from "./_components/sign-in-dialog.tsx";
import VisitHistory from "./_components/visit-history.tsx";
import VisitRow from "./_components/visit-row.tsx";
import { startOfTodayIso } from "./_lib/format.ts";

function Stat({ icon: Icon, label, value, tone }: { icon: typeof Users; label: string; value: number; tone?: "amber" }) {
  return (
    <div className="rounded-xl border bg-card p-3">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Icon className="w-3.5 h-3.5" />{label}</p>
      <p className={tone === "amber" && value > 0 ? "text-lg font-semibold tabular-nums text-amber-700 dark:text-amber-400" : "text-lg font-semibold tabular-nums"}>{value}</p>
    </div>
  );
}

function VisitorsInner() {
  const { homeId, choose } = useHomeCommunity();
  const data = useQuery(api.visitorLog.current, { locationId: homeId });
  const clearStale = useMutation(api.visitorLog.signOutBefore);
  const [addingState, setAdding] = useState(false);
  const [linkedNew, clearLinkedNew] = useLinkParam("new");
  const adding = addingState || linkedNew !== null;
  const stopAdding = () => { setAdding(false); if (linkedNew !== null) clearLinkedNew(); };
  const [clearing, setClearing] = useState(false);
  const [tab, setTab] = useState("now");
  const today = startOfTodayIso();

  if (data === undefined) {
    return (
      <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-4">
        <Skeleton className="h-12 w-72" />
        <div className="grid gap-3 grid-cols-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16" />)}</div>
        {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}
      </div>
    );
  }
  if (!data) {
    return (
      <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-4">
        <div className="flex justify-end"><CommunityPicker value={homeId ?? null} onChange={choose} /></div>
        <p className="text-sm text-muted-foreground">Pick a community to see its visitor log.</p>
      </div>
    );
  }

  const stale = data.visitors.filter((v) => isStale(v.signedInAt, today));
  const fromTablet = data.visitors.filter((v) => v.selfService).length;

  const onClear = async () => {
    setClearing(true);
    try {
      const n = await clearStale({ locationId: data.locationId, beforeIso: today });
      toast.success(`Signed out ${n} visitor${n === 1 ? "" : "s"}`);
    } catch (err) {
      toast.error(errorText(err, "Couldn't sign them out"));
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-6">
      <div className="no-print flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-60">
          <h1 className="text-2xl font-bold flex items-center gap-2"><BookUser className="w-6 h-6 text-primary" />Visitor Log</h1>
          <p className="text-sm text-muted-foreground mt-1 text-pretty">Who's in the building right now, and every visit before.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <CommunityPicker value={data.locationId} onChange={choose} />
          <Button asChild variant="secondary" className="cursor-pointer"><Link to="/visitors/kiosk"><Tablet className="w-4 h-4" />Lobby tablet mode</Link></Button>
          <Button onClick={() => setAdding(true)} className="cursor-pointer"><Plus className="w-4 h-4" />Sign in visitor</Button>
        </div>
      </div>

      <div className="no-print grid gap-3 grid-cols-3">
        <Stat icon={Users} label="In the building" value={data.visitors.length} />
        <Stat icon={Tablet} label="Signed in on tablet" value={fromTablet} />
        <Stat icon={Clock} label="From earlier days" value={stale.length} tone="amber" />
      </div>

      <Tabs value={tab} onValueChange={setTab} className="no-print">
        <TabsList>
          <TabsTrigger value="now" className="cursor-pointer">In the building{data.visitors.length ? ` (${data.visitors.length})` : ""}</TabsTrigger>
          <TabsTrigger value="history" className="cursor-pointer">History</TabsTrigger>
        </TabsList>
        <TabsContent value="now" className="pt-4 space-y-3">
          {data.visitors.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" onClick={() => window.print()} className="cursor-pointer"><Printer className="w-4 h-4" />Print emergency list</Button>
              {stale.length > 0 && (
                <Button size="sm" variant="ghost" disabled={clearing} onClick={onClear} className="cursor-pointer">
                  {clearing && <Spinner />}Sign out {stale.length} from earlier days
                </Button>
              )}
            </div>
          )}
          {data.visitors.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon"><UserRoundCheck /></EmptyMedia>
                <EmptyTitle>No visitors in the building</EmptyTitle>
                <EmptyDescription>Sign visitors in here, or set up a lobby tablet so they can sign themselves in.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button size="sm" onClick={() => setAdding(true)} className="cursor-pointer"><Plus className="w-4 h-4" />Sign in visitor</Button>
              </EmptyContent>
            </Empty>
          ) : (
            <div className="space-y-2">
              {data.visitors.map((v) => <VisitRow key={v._id} visit={v} canDelete={data.canDelete} stale={isStale(v.signedInAt, today)} />)}
            </div>
          )}
        </TabsContent>
        <TabsContent value="history" className="pt-4">
          {tab === "history" && <VisitHistory locationId={data.locationId} canDelete={data.canDelete} />}
        </TabsContent>
      </Tabs>

      <EmergencyRoster locationName={data.locationName} visitors={data.visitors} />
      {adding && <SignInDialog locationId={data.locationId} onClose={stopAdding} />}
    </div>
  );
}

export default function VisitorsPage() {
  return (
    <>
      <AuthLoading><div className="p-6 max-w-5xl mx-auto"><Skeleton className="h-64 w-full" /></div></AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <p className="text-muted-foreground">Sign in to view the visitor log.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated><VisitorsInner /></Authenticated>
    </>
  );
}
