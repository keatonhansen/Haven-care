import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { Authenticated, AuthLoading, Unauthenticated } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription } from "@/components/ui/empty.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { XCircle, RotateCcw, ArrowLeft } from "lucide-react";
import { format } from "date-fns";
import { Link } from "react-router-dom";
import { toast } from "sonner";

const LOST_REASON_LABELS: Record<string, string> = {
  chose_competitor: "Chose a Competitor",
  cost: "Cost",
  passed_away: "Passed Away",
  chose_home_care: "Chose Home Care",
  not_ready: "Not Ready Yet",
  unresponsive: "Unresponsive",
  other: "Other",
};

function LostLeadCard({ lead }: { lead: Doc<"leads"> }) {
  const reactivate = useMutation(api.leads.reactivate);
  const [reactivating, setReactivating] = useState(false);

  const handleReactivate = async () => {
    setReactivating(true);
    try {
      await reactivate({ id: lead._id });
      toast.success("Lead reactivated into the pipeline");
    } catch {
      toast.error("Failed to reactivate lead");
    } finally {
      setReactivating(false);
    }
  };

  return (
    <Card>
      <CardContent className="pt-4 pb-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Link to={`/leads/${lead._id}`} className="font-medium text-sm hover:underline">
                {lead.firstName} {lead.lastName}
              </Link>
              {lead.lostReason && (
                <Badge variant="secondary" className="text-xs">
                  {LOST_REASON_LABELS[lead.lostReason] ?? lead.lostReason}
                </Badge>
              )}
            </div>
            {lead.lostNotes && <p className="text-sm text-muted-foreground mt-1">{lead.lostNotes}</p>}
            {lead.lostAt && (
              <p className="text-xs text-muted-foreground mt-1">
                Marked lost {format(new Date(lead.lostAt), "MMM d, yyyy")}
              </p>
            )}
          </div>
          <Button size="sm" variant="secondary" onClick={handleReactivate} disabled={reactivating} className="shrink-0 cursor-pointer">
            <RotateCcw className="w-3.5 h-3.5 mr-1.5" /> {reactivating ? "Reactivating..." : "Reactivate"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function LostLeadsInner() {
  const leads = useQuery(api.leads.list, { includeLost: true });
  const lostLeads = leads?.filter((l) => !!l.lostAt);

  return (
    <div className="p-4 md:p-6 max-w-4xl mx-auto space-y-6">
      <div>
        <Link to="/pipeline" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-primary mb-2">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Pipeline
        </Link>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <XCircle className="w-6 h-6 text-muted-foreground" />
          Lost Leads
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Prospects disqualified or lost from the pipeline. Track why leads don't convert to spot patterns.
        </p>
      </div>

      {leads === undefined ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}
        </div>
      ) : lostLeads && lostLeads.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><XCircle /></EmptyMedia>
            <EmptyTitle>No lost leads</EmptyTitle>
            <EmptyDescription>
              Leads marked as lost or disqualified from a resident profile will show up here.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-3">
          {lostLeads?.map((lead) => <LostLeadCard key={lead._id} lead={lead} />)}
        </div>
      )}
    </div>
  );
}

export default function LostLeadsPage() {
  return (
    <>
      <AuthLoading>
        <div className="p-8 space-y-4">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}
        </div>
      </AuthLoading>
      <Unauthenticated>
        <div className="p-8 flex flex-col items-center gap-4">
          <p className="text-muted-foreground">Please sign in to view lost leads.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated>
        <LostLeadsInner />
      </Authenticated>
    </>
  );
}
