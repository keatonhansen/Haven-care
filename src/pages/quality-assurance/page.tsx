import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { ClipboardCheck } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import QuarterBoard from "./_components/quarter-board.tsx";
import CommitteeLog from "./_components/committee-log.tsx";
import GrievanceLog from "./_components/grievance-log.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { usePermissions } from "@/hooks/use-permissions.ts";

function QaInner() {
  const me = useQuery(api.users.getCurrentUser);
  const perms = usePermissions();
  const allowed = perms.can("quality_assurance", "edit");
  const locations = useQuery(api.locations.list);
  const [params, setParams] = useSearchParams();
  const { homeId: picked, choose: setPicked } = useHomeCommunity();
  const isCorporate = me?.role === "corporate";
  const locationId = isCorporate ? picked ?? me?.locationId ?? locations?.[0]?._id : undefined;
  const overview = useQuery(api.qa.overview, me && allowed && (!isCorporate || locationId) ? { locationId } : "skip");

  if (me === undefined || !perms.loaded) return <Skeleton className="h-72 w-full" />;
  if (!me || !allowed) {
    return <p className="py-16 text-center text-muted-foreground">Quality assurance is available to leadership and nursing.</p>;
  }
  const tab = params.get("tab") ?? "reviews";
  const dueCount = overview?.quarters.filter((q) => q.reviewStatus === "due" || q.reviewStatus === "overdue").length ?? 0;
  const missed = overview?.quarters.filter((q) => q.meetingStatus === "missed").length ?? 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><ClipboardCheck className="w-6 h-6 text-primary" />Quality Assurance</h1>
          <p className="text-sm text-muted-foreground">Quarterly incident review (R432-270-7), QA committee meetings (R432-270-5) and the resident grievance log.</p>
        </div>
        {isCorporate && locations && (
          <Select value={locationId ?? ""} onValueChange={(v) => setPicked(v as Id<"locations">)}>
            <SelectTrigger className="w-48"><SelectValue placeholder="Choose a location" /></SelectTrigger>
            <SelectContent>{locations.map((l) => <SelectItem key={l._id} value={l._id}>{l.name}</SelectItem>)}</SelectContent>
          </Select>
        )}
      </div>

      {overview === undefined ? (
        <Skeleton className="h-72 w-full" />
      ) : !overview?.locationId ? (
        <p className="py-16 text-center text-muted-foreground">Choose a location to see its quality program.</p>
      ) : (
        <Tabs value={tab} onValueChange={(t) => setParams({ tab: t }, { replace: true })}>
          <TabsList className="overflow-x-auto overflow-y-hidden max-w-full justify-start">
            <TabsTrigger value="reviews" className="cursor-pointer gap-1.5">
              Incident review{dueCount > 0 && <Badge variant="destructive" className="h-5 px-1.5 text-[10px]">{dueCount}</Badge>}
            </TabsTrigger>
            <TabsTrigger value="committee" className="cursor-pointer gap-1.5">
              QA committee{missed > 0 && <Badge variant="destructive" className="h-5 px-1.5 text-[10px]">{missed}</Badge>}
            </TabsTrigger>
            <TabsTrigger value="grievances" className="cursor-pointer gap-1.5">
              Grievances{overview.openGrievances > 0 && <Badge variant={overview.overdueGrievances ? "destructive" : "secondary"} className="h-5 px-1.5 text-[10px]">{overview.openGrievances}</Badge>}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="reviews" className="pt-3">
            <QuarterBoard locationId={overview.locationId} quarters={overview.quarters} canSign={overview.canSign} />
          </TabsContent>
          <TabsContent value="committee" className="pt-3">
            <CommitteeLog locationId={overview.locationId} quarters={overview.quarters} canDelete={overview.canSign} defaultAdmin={overview.canSign ? me.name ?? "" : ""} />
          </TabsContent>
          <TabsContent value="grievances" className="pt-3">
            <GrievanceLog locationId={overview.locationId} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

export default function QualityAssurancePage() {
  return (
    <div className="max-w-5xl mx-auto px-4 py-6">
      <AuthLoading><Skeleton className="h-72 w-full" /></AuthLoading>
      <Unauthenticated>
        <div className="py-16 text-center space-y-3"><p className="text-muted-foreground">Sign in to view quality assurance.</p><SignInButton /></div>
      </Unauthenticated>
      <Authenticated><QaInner /></Authenticated>
    </div>
  );
}
