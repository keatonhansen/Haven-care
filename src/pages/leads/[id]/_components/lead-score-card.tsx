import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { formatDistanceToNow } from "date-fns";
import { plural } from "@/lib/plural.ts";
import { toast } from "sonner";
import { Gauge, UserCircle } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import LeadScoreBadge from "@/components/lead-score-badge.tsx";
import { localDay } from "@/lib/med-safety.ts";
import { errorMessage } from "@/lib/physician-orders.ts";
import { TIER_META } from "@/lib/sales-intel.ts";

const SALES_ROLES = ["corporate", "admin", "sales", "marketing"];

export default function LeadScoreCard({ lead, users }: { lead: Doc<"leads">; users: Doc<"users">[] | undefined }) {
  const [today] = useState(() => localDay(new Date()));
  const score = useQuery(api.salesIntel.getLeadScore, { leadId: lead._id, today });
  const assign = useMutation(api.salesIntel.assignLead);
  const [open, setOpen] = useState(false);

  // Only people who sell, scoped to the lead's location (corporate can sell anywhere)
  const salespeople = (users ?? []).filter(
    (u) => SALES_ROLES.includes(u.role ?? "") && (u.role === "corporate" || u.locationId === lead.locationId),
  );

  const handleAssign = async (value: string) => {
    try {
      await assign({ leadId: lead._id, assignedTo: value === "none" ? undefined : (value as Id<"users">) });
      toast.success(value === "none" ? "Unassigned" : "Salesperson assigned");
    } catch (err) {
      toast.error(errorMessage(err, "Could not assign lead"));
    }
  };

  // Scores only apply to active prospects
  if (score === null) return null;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm flex items-center gap-2"><Gauge className="w-4 h-4 text-muted-foreground" /> Lead Score</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {score === undefined ? (
          <Skeleton className="h-16 w-full" />
        ) : (
          <>
            <div className="flex items-center gap-3">
              <LeadScoreBadge score={score.score} tier={score.tier} className="text-base px-2.5 py-1" />
              <div className="min-w-0">
                <p className="text-sm font-medium">{TIER_META[score.tier].label} lead</p>
                <p className="text-xs text-muted-foreground truncate">
                  {plural(score.touches30d, "touch", "touches")}, {plural(score.calls30d, "call")} in 30 days
                  {score.lastTouchAt ? ` · last ${formatDistanceToNow(new Date(score.lastTouchAt), { addSuffix: true })}` : ""}
                </p>
              </div>
            </div>
            <button type="button" onClick={() => setOpen((o) => !o)} className="text-xs text-primary hover:underline cursor-pointer">
              {open ? "Hide" : "Why this score?"}
            </button>
            {open && (
              <ul className="text-xs text-muted-foreground space-y-0.5 list-disc pl-4">
                {score.reasons.map((r) => <li key={r}>{r}</li>)}
              </ul>
            )}
          </>
        )}
        <div className="border-t pt-3 space-y-1.5">
          <p className="text-xs text-muted-foreground flex items-center gap-1.5"><UserCircle className="w-3.5 h-3.5" /> Salesperson</p>
          <Select value={lead.assignedTo ?? "none"} onValueChange={handleAssign}>
            <SelectTrigger className="h-8 text-sm cursor-pointer"><SelectValue placeholder="Unassigned" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Unassigned</SelectItem>
              {salespeople.map((u) => <SelectItem key={u._id} value={u._id}>{u.name ?? u.email ?? "Unnamed"}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </CardContent>
    </Card>
  );
}
