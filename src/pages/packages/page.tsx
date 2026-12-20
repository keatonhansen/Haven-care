import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { AlarmClock, Mail, Package, Plus, Users } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { isOverdue, OVERDUE_DAYS } from "@/convex/packageLogLogic.ts";
import CommunityPicker from "@/components/community-picker.tsx";
import ReceiveDialog from "@/components/packages/receive-dialog.tsx";
import WaitingPackages from "@/components/packages/waiting-packages.tsx";
import { Button } from "@/components/ui/button.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { useLinkParam } from "@/hooks/use-link-param.ts";
import { cn } from "@/lib/utils.ts";
import PackageHistory from "./_components/package-history.tsx";

function Stat({ icon: Icon, label, value, tone }: { icon: typeof Package; label: string; value: number; tone?: "amber" }) {
  return (
    <div className="rounded-xl border bg-card p-3">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Icon className="w-3.5 h-3.5" />{label}</p>
      <p className={cn("text-lg font-semibold tabular-nums", tone === "amber" && value > 0 && "text-amber-700 dark:text-amber-400")}>{value}</p>
    </div>
  );
}

function PackagesInner() {
  const { homeId, choose } = useHomeCommunity();
  const data = useQuery(api.packageLog.waiting, { locationId: homeId });
  const [addingState, setAdding] = useState(false);
  const [linkedNew, clearLinkedNew] = useLinkParam("new");
  const adding = addingState || linkedNew !== null;
  const stopAdding = () => { setAdding(false); if (linkedNew !== null) clearLinkedNew(); };
  const [tab, setTab] = useState("waiting");
  const [now] = useState(() => Date.now());

  if (data === undefined) {
    return (
      <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-4">
        <Skeleton className="h-12 w-72" />
        <div className="grid gap-3 grid-cols-2 sm:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16" />)}</div>
        {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24 w-full" />)}
      </div>
    );
  }
  if (!data) {
    return (
      <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-4">
        <div className="flex justify-end"><CommunityPicker value={homeId ?? null} onChange={choose} /></div>
        <p className="text-sm text-muted-foreground">Pick a community to see its package log.</p>
      </div>
    );
  }

  const residents = new Set(data.items.map((i) => i.leadId)).size;
  const mail = data.items.filter((i) => i.kind === "mail").length;
  const overdue = data.items.filter((i) => isOverdue(i.receivedAt, now)).length;

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-6">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-60">
          <h1 className="text-2xl font-bold flex items-center gap-2"><Package className="w-6 h-6 text-primary" />Packages & Mail</h1>
          <p className="text-sm text-muted-foreground mt-1 text-pretty">Log deliveries as they arrive and record who picked them up.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <CommunityPicker value={data.locationId} onChange={choose} />
          <Button onClick={() => setAdding(true)} className="cursor-pointer"><Plus className="w-4 h-4" />Log package</Button>
        </div>
      </div>

      <div className="grid gap-3 grid-cols-2 sm:grid-cols-4">
        <Stat icon={Package} label="Waiting" value={data.items.length} />
        <Stat icon={Users} label="Residents" value={residents} />
        <Stat icon={Mail} label="Mail" value={mail} />
        <Stat icon={AlarmClock} label={`Waiting ${OVERDUE_DAYS}+ days`} value={overdue} tone="amber" />
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="waiting" className="cursor-pointer">Waiting{data.items.length ? ` (${data.items.length})` : ""}</TabsTrigger>
          <TabsTrigger value="history" className="cursor-pointer">History</TabsTrigger>
        </TabsList>
        <TabsContent value="waiting" className="pt-4">
          <WaitingPackages items={data.items} canDelete={data.canDelete} onReceive={() => setAdding(true)} />
        </TabsContent>
        <TabsContent value="history" className="pt-4">
          {tab === "history" && <PackageHistory locationId={data.locationId} canDelete={data.canDelete} />}
        </TabsContent>
      </Tabs>

      {adding && <ReceiveDialog locationId={data.locationId} onClose={stopAdding} />}
    </div>
  );
}

export default function PackagesPage() {
  return (
    <>
      <AuthLoading><div className="p-6 max-w-4xl mx-auto"><Skeleton className="h-64 w-full" /></div></AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <p className="text-muted-foreground">Sign in to view the package log.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated><PackagesInner /></Authenticated>
    </>
  );
}
