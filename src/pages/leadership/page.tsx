import { useQuery } from "convex/react";
import { useSearchParams } from "react-router-dom";
import { Authenticated, AuthLoading, Unauthenticated } from "convex/react";
import { Crown } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import CommunityPicker from "@/components/community-picker.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import ActingAdmin from "./_components/acting-admin.tsx";
import CallList from "./_components/call-list.tsx";
import RecordsArchive from "./_components/records-archive.tsx";

function LeadershipInner() {
  const me = useQuery(api.users.getCurrentUser);
  const { homeId, choose } = useHomeCommunity();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") ?? "acting";
  const locationId = homeId ?? me?.locationId ?? undefined;

  if (me === undefined) return <div className="p-6 max-w-5xl mx-auto"><Skeleton className="h-40 w-full" /></div>;

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-5">
      <div className="no-print flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-60">
          <h1 className="text-2xl font-bold flex items-center gap-2"><Crown className="w-6 h-6 text-primary" />Leadership</h1>
          <p className="text-sm text-muted-foreground mt-1">Who is in charge, who to call in an emergency, and records kept after people leave.</p>
        </div>
        <CommunityPicker value={locationId ?? null} onChange={choose} />
      </div>
      <Tabs value={tab} onValueChange={(t) => setParams({ tab: t }, { replace: true })}>
        <TabsList className="no-print">
          <TabsTrigger value="acting" className="cursor-pointer">Acting administrator</TabsTrigger>
          <TabsTrigger value="calllist" className="cursor-pointer">Emergency call list</TabsTrigger>
          <TabsTrigger value="records" className="cursor-pointer">Records archive</TabsTrigger>
        </TabsList>
        <TabsContent value="acting" className="pt-4"><ActingAdmin locationId={locationId} myName={me?.name ?? ""} /></TabsContent>
        <TabsContent value="calllist" className="pt-4"><CallList locationId={locationId} /></TabsContent>
        <TabsContent value="records" className="pt-4"><RecordsArchive locationId={locationId} /></TabsContent>
      </Tabs>
    </div>
  );
}

export default function LeadershipPage() {
  return (
    <>
      <AuthLoading><div className="p-6"><Skeleton className="h-40 w-full" /></div></AuthLoading>
      <Unauthenticated><div className="p-6"><SignInButton /></div></Unauthenticated>
      <Authenticated><LeadershipInner /></Authenticated>
    </>
  );
}
