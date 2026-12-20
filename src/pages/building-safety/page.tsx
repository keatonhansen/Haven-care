import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { useSearchParams } from "react-router-dom";
import { ClipboardCheck, Droplets, Flame, ShieldCheck } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import CommunityPicker from "@/components/community-picker.tsx";
import WaterLog from "./_components/water-log.tsx";
import InspectionLog from "./_components/inspection-log.tsx";
import DrillLog from "./_components/drill-log.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";

function BuildingSafetyInner() {
  const me = useQuery(api.users.getCurrentUser);
  const locations = useQuery(api.locations.list, me?.role === "corporate" ? {} : "skip");
  const { homeId: picked, choose: setPicked } = useHomeCommunity();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") ?? "drills";
  // Corporate has no community of their own, so default to the first one
  const locationId = picked ?? (me?.role === "corporate" ? locations?.[0]?._id : undefined);

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-bold flex items-center gap-2"><ShieldCheck className="w-6 h-6 text-primary" />Building Safety</h1>
          <p className="text-sm text-muted-foreground mt-1">Fire drills, hot water checks and administrator safety inspections, per community.</p>
        </div>
        <CommunityPicker value={locationId ?? null} onChange={setPicked} />
      </div>
      <Tabs value={tab} onValueChange={(t) => setParams({ tab: t }, { replace: true })}>
        <TabsList>
          <TabsTrigger value="drills" className="cursor-pointer"><Flame className="w-3.5 h-3.5" />Fire drills</TabsTrigger>
          <TabsTrigger value="water" className="cursor-pointer"><Droplets className="w-3.5 h-3.5" />Hot water</TabsTrigger>
          <TabsTrigger value="inspections" className="cursor-pointer"><ClipboardCheck className="w-3.5 h-3.5" />Inspections</TabsTrigger>
        </TabsList>
        <TabsContent value="drills" className="pt-4"><DrillLog locationId={locationId} /></TabsContent>
        <TabsContent value="water" className="pt-4"><WaterLog locationId={locationId} /></TabsContent>
        <TabsContent value="inspections" className="pt-4"><InspectionLog locationId={locationId} /></TabsContent>
      </Tabs>
    </div>
  );
}

export default function BuildingSafetyPage() {
  return (
    <>
      <AuthLoading><div className="p-6 max-w-5xl mx-auto"><Skeleton className="h-64 w-full" /></div></AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <p className="text-muted-foreground">Sign in to view building safety logs.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated><BuildingSafetyInner /></Authenticated>
    </>
  );
}
