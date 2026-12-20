import { useMemo, useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { useSearchParams } from "react-router-dom";
import { motion } from "motion/react";
import { ClipboardCheck } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { surveyMap, worstLevel } from "@/convex/maintOverviewLogic.ts";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import CommunityPicker from "@/components/community-picker.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { localToday } from "@/lib/day.ts";
import { cn } from "@/lib/utils.ts";
import OverviewTab from "./_components/overview-tab.tsx";
import SurveyMapTab from "./_components/survey-map-tab.tsx";
import RecordsTab from "./_components/records-tab.tsx";
import { LEVEL_DOT, LEVEL_TINT, LEVEL_WORD, surveyInput } from "./_lib/overview.ts";

const TABS = ["overview", "survey", "records"] as const;
type Tab = (typeof TABS)[number];
const isTab = (s: string | null): s is Tab => !!s && (TABS as readonly string[]).includes(s);

function MaintenanceInner() {
  const { me, homeId, choose } = useHomeCommunity();
  const [today] = useState(localToday);
  const [params, setParams] = useSearchParams();
  const tabParam = params.get("tab");
  const tab: Tab = isTab(tabParam) ? tabParam : "overview";
  const data = useQuery(api.maintOverview.overview, { locationId: homeId, today });
  const ready = data && data.locationId !== null ? data : null;
  const requirements = useMemo(() => (ready ? surveyMap(surveyInput(ready, today)) : []), [ready, today]);
  const overall = worstLevel(requirements.map((r) => r.level));
  const preparedBy = me?.name ?? "Staff";

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start gap-3">
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-bold flex items-center gap-2"><ClipboardCheck className="w-6 h-6 text-primary" />Maintenance Overview</h1>
          <p className="text-sm text-muted-foreground mt-1 max-w-2xl text-pretty">
            What needs attention today, how each R432-270-25 requirement stands, and every maintenance record in one place.
          </p>
        </div>
        <CommunityPicker value={ready?.locationId ?? homeId ?? null} onChange={choose} />
      </div>

      {data === undefined ? (
        <div className="space-y-3">
          <div className="grid gap-3 grid-cols-2 lg:grid-cols-6">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-28" />)}</div>
          <div className="grid gap-4 lg:grid-cols-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-48" />)}</div>
        </div>
      ) : !ready ? (
        <p className="text-sm text-muted-foreground">Pick a community to see its maintenance overview.</p>
      ) : (
        <>
          <motion.div
            initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, ease: "easeOut" }}
            className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border px-4 py-3", LEVEL_TINT[overall])}
          >
            <span className={cn("w-2.5 h-2.5 rounded-full", LEVEL_DOT[overall])} />
            <p className="text-sm font-semibold">Survey readiness: {LEVEL_WORD[overall]}</p>
            <p className="text-sm opacity-80">
              {requirements.filter((r) => r.level === "green").length} of {requirements.length} requirements ready for {ready.locationName}
            </p>
          </motion.div>

          <Tabs value={tab} onValueChange={(v) => setParams(v === "overview" ? {} : { tab: v }, { replace: true })}>
            <TabsList>
              <TabsTrigger value="overview" className="cursor-pointer">Overview</TabsTrigger>
              <TabsTrigger value="survey" className="cursor-pointer">Survey map</TabsTrigger>
              <TabsTrigger value="records" className="cursor-pointer">Records</TabsTrigger>
            </TabsList>
            <TabsContent value="overview" className="mt-4">
              <OverviewTab data={ready} today={today} />
            </TabsContent>
            <TabsContent value="survey" className="mt-4">
              <SurveyMapTab requirements={requirements} communityName={ready.locationName} preparedBy={preparedBy} />
            </TabsContent>
            <TabsContent value="records" className="mt-4">
              {tab === "records" && <RecordsTab locationId={ready.locationId} today={today} communityName={ready.locationName} preparedBy={preparedBy} />}
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  );
}

export default function MaintenanceOverviewPage() {
  return (
    <>
      <AuthLoading><div className="p-6 max-w-6xl mx-auto"><Skeleton className="h-64 w-full" /></div></AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <p className="text-muted-foreground">Sign in to view the maintenance overview.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated><MaintenanceInner /></Authenticated>
    </>
  );
}
