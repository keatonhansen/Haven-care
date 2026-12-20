import { useState } from "react";
import { Authenticated, useQuery } from "convex/react";
import { useSearchParams } from "react-router-dom";
import { subDays } from "date-fns";
import { ShieldCheck } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { localDay } from "@/lib/med-safety.ts";
import DoseCompliance from "./_components/dose-compliance.tsx";
import PrnFollowUps from "./_components/prn-follow-ups.tsx";
import ControlledCounts from "./_components/controlled-counts.tsx";
import CosignQueue from "./_components/cosign-queue.tsx";
import FridgeLog from "./_components/fridge-log.tsx";
import WasteDestruction from "./_components/waste-destruction.tsx";
import AiReview from "./_components/ai-review.tsx";
import { usePermissions } from "@/hooks/use-permissions.ts";

function CountBadge({ value, tone }: { value: number | undefined; tone: "amber" | "red" }) {
  if (!value) return null;
  return (
    <span className={`ml-1.5 rounded-full text-white text-[10px] px-1.5 py-0.5 tabular-nums ${tone === "red" ? "bg-red-600" : "bg-amber-700"}`}>
      {value}
    </span>
  );
}

function MedSafetyInner() {
  const currentUser = useQuery(api.users.getCurrentUser);
  const perms = usePermissions();
  const canView = perms.can("med_safety", "edit");
  const [dates] = useState(() => [localDay(new Date()), localDay(subDays(new Date(), 1))]);
  const followUps = useQuery(api.medSafety.listPrnFollowUps, canView ? { dates } : "skip");
  const discrepancies = useQuery(api.medSafety.listDiscrepancies, canView ? {} : "skip");
  const cosigns = useQuery(api.medOversight.listCosigns, canView ? {} : "skip");
  const [params] = useSearchParams();
  const [tab, setTab] = useState(() => params.get("tab") ?? "compliance");

  if (currentUser === undefined || !perms.loaded) {
    return <div className="p-6 max-w-6xl mx-auto space-y-4"><Skeleton className="h-12 w-72" /><Skeleton className="h-64 w-full" /></div>;
  }
  if (!canView) {
    return (
      <div className="p-6 max-w-6xl mx-auto">
        <p className="text-muted-foreground">Med Safety is available to clinical staff and administrators.</p>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2"><ShieldCheck className="w-6 h-6 text-primary" /> Med Safety</h1>
        <p className="text-sm text-muted-foreground mt-1">Missed and late doses, PRN follow-ups, controlled counts, nurse co-signs, fridge temperatures and medication destruction.</p>
      </div>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="compliance" className="cursor-pointer">
            <span className="sm:hidden">Doses</span><span className="hidden sm:inline">Dose Compliance</span>
          </TabsTrigger>
          <TabsTrigger value="prn" className="cursor-pointer">
            <span className="sm:hidden">PRN</span><span className="hidden sm:inline">PRN Follow-ups</span>
            <CountBadge value={followUps?.length} tone="amber" />
          </TabsTrigger>
          <TabsTrigger value="controlled" className="cursor-pointer">
            <span className="sm:hidden">Counts</span><span className="hidden sm:inline">Controlled Counts</span>
            <CountBadge value={discrepancies?.filter((d) => d.status === "discrepancy").length} tone="red" />
          </TabsTrigger>
          <TabsTrigger value="cosign" className="cursor-pointer">
            <span className="sm:hidden">Co-sign</span><span className="hidden sm:inline">Nurse Co-sign</span>
            <CountBadge value={cosigns?.pending.length} tone="amber" />
          </TabsTrigger>
          <TabsTrigger value="fridge" className="cursor-pointer">
            <span className="sm:hidden">Fridge</span><span className="hidden sm:inline">Fridge Temps</span>
          </TabsTrigger>
          <TabsTrigger value="waste" className="cursor-pointer">
            <span className="sm:hidden">Waste</span><span className="hidden sm:inline">Waste & Destruction</span>
          </TabsTrigger>
          <TabsTrigger value="ai-review" className="cursor-pointer">
            <span className="sm:hidden">AI</span><span className="hidden sm:inline">AI Review</span>
          </TabsTrigger>
        </TabsList>
        <TabsContent value="compliance" className="pt-4"><DoseCompliance /></TabsContent>
        <TabsContent value="prn" className="pt-4"><PrnFollowUps /></TabsContent>
        <TabsContent value="controlled" className="pt-4"><ControlledCounts /></TabsContent>
        <TabsContent value="cosign" className="pt-4"><CosignQueue myName={currentUser?.name ?? ""} /></TabsContent>
        <TabsContent value="fridge" className="pt-4"><FridgeLog /></TabsContent>
        <TabsContent value="waste" className="pt-4"><WasteDestruction myName={currentUser?.name ?? ""} /></TabsContent>
        <TabsContent value="ai-review" className="pt-4"><AiReview /></TabsContent>
      </Tabs>
    </div>
  );
}

export default function MedSafetyPage() {
  return (
    <Authenticated>
      <MedSafetyInner />
    </Authenticated>
  );
}
