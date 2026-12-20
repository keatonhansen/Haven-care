import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { useSearchParams } from "react-router-dom";
import { BedDouble } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import CommunityPicker from "@/components/community-picker.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { todayLocal } from "@/pages/time-clock/_lib/format.ts";
import ApartmentBoard from "./_components/apartment-board.tsx";
import WaitlistPanel from "./_components/waitlist-panel.tsx";
import OccupancyTrends from "./_components/occupancy-trends.tsx";
import CensusReportDialog from "./_components/census-report-dialog.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";

function CensusInner() {
  const [params, setParams] = useSearchParams();
  const raw = params.get("tab");
  const tab = raw === "waitlist" || raw === "trends" ? raw : "board";
  const setTab = (t: string) => setParams(t === "board" ? {} : { tab: t }, { replace: true });
  const { homeId: picked, choose: setPicked } = useHomeCommunity();
  const [today] = useState(todayLocal);
  const data = useQuery(api.rooms.board, { locationId: picked ?? undefined, today });

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-bold flex items-center gap-2"><BedDouble className="w-6 h-6 text-primary" />Apartments &amp; Waitlist</h1>
          <p className="text-sm text-muted-foreground mt-1">Which apartments are open, on hold or turning over, who's next in line, and how occupancy is trending.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {data?.locationId && <CensusReportDialog locationId={data.locationId} />}
          <CommunityPicker value={picked ?? data?.locationId ?? null} onChange={setPicked} />
        </div>
      </div>

      {data === undefined ? (
        <div className="grid gap-2.5 grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">{Array.from({ length: 12 }).map((_, i) => <Skeleton key={i} className="h-28" />)}</div>
      ) : data === null ? (
        <p className="text-sm text-muted-foreground">Pick a community to see its apartments.</p>
      ) : (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="board" className="cursor-pointer">Apartments</TabsTrigger>
            <TabsTrigger value="waitlist" className="cursor-pointer">Waitlist{data.waitlistCount > 0 ? ` (${data.waitlistCount})` : ""}</TabsTrigger>
            <TabsTrigger value="trends" className="cursor-pointer">Trends</TabsTrigger>
          </TabsList>
          <TabsContent value="board" className="mt-4"><ApartmentBoard data={data} onOpenWaitlist={() => setTab("waitlist")} /></TabsContent>
          <TabsContent value="waitlist" className="mt-4"><WaitlistPanel key={data.locationId} locationId={data.locationId} wings={data.wings} /></TabsContent>
          {/* Only subscribe to the trends query while the tab is open */}
          <TabsContent value="trends" className="mt-4">{tab === "trends" && <OccupancyTrends locationId={data.locationId} />}</TabsContent>
        </Tabs>
      )}
    </div>
  );
}

export default function CensusPage() {
  return (
    <>
      <AuthLoading><div className="p-6 max-w-7xl mx-auto"><Skeleton className="h-64 w-full" /></div></AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <p className="text-muted-foreground">Sign in to view apartments.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated><CensusInner /></Authenticated>
    </>
  );
}
