import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Plus, Phone, Mail, AlertCircle, XCircle, Megaphone, CalendarClock, TrendingUp, Globe } from "lucide-react";
import { useNavigate, Link } from "react-router-dom";
import { cn } from "@/lib/utils.ts";
import { plural } from "@/lib/plural.ts";
import AddLeadDialog from "./_components/add-lead-dialog.tsx";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import type { ScoreTier } from "@/convex/leadScore.ts";
import LeadScoreBadge from "@/components/lead-score-badge.tsx";
import { localDay } from "@/lib/med-safety.ts";
import { format, isPast, isToday, parseISO } from "date-fns";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { useLinkParam } from "@/hooks/use-link-param.ts";

const STAGES: { key: Doc<"leads">["stage"]; label: string; color: string; dot: string }[] = [
  { key: "inquiry", label: "Inquiry", color: "border-blue-300 bg-blue-50 dark:bg-blue-950/20", dot: "bg-blue-400" },
  { key: "tour", label: "Tour", color: "border-purple-300 bg-purple-50 dark:bg-purple-950/20", dot: "bg-purple-400" },
  { key: "application", label: "Application", color: "border-orange-300 bg-orange-50 dark:bg-orange-950/20", dot: "bg-orange-400" },
  { key: "approved", label: "Approved", color: "border-green-300 bg-green-50 dark:bg-green-950/20", dot: "bg-green-400" },
  { key: "moved_in", label: "Moved In", color: "border-teal-300 bg-teal-50 dark:bg-teal-950/20", dot: "bg-teal-400" },
];

function followUpBadge(dateStr: string | undefined) {
  if (!dateStr) return null;
  const date = parseISO(dateStr);
  const overdue = isPast(date) && !isToday(date);
  const due = isToday(date);
  if (!overdue && !due) {
    return (
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <CalendarClock className="w-3 h-3" /> Follow up {format(date, "MMM d")}
      </div>
    );
  }
  return (
    <div className={cn(
      "flex items-center gap-1.5 text-xs font-medium rounded px-1.5 py-0.5 w-fit",
      overdue ? "bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-400" : "bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400",
    )}>
      <AlertCircle className="w-3 h-3" /> {overdue ? "Follow-up overdue" : "Follow up today"}
    </div>
  );
}

function LeadCard({ lead, score }: { lead: Doc<"leads">; score?: { score: number; tier: ScoreTier } }) {
  const navigate = useNavigate();
  return (
    <button
      onClick={() => navigate(`/leads/${lead._id}`)}
      className="w-full text-left bg-card rounded-lg border p-3 shadow-sm hover:shadow-md hover:border-primary/30 transition-all cursor-pointer space-y-2"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="font-medium text-sm min-w-0 truncate">{lead.firstName} {lead.lastName}</p>
        {score && <LeadScoreBadge score={score.score} tier={score.tier} className="shrink-0" />}
      </div>
      {lead.careLevel && <p className="text-xs text-muted-foreground">{lead.careLevel}</p>}
      <div className="space-y-1">
        {lead.phone && (
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Phone className="w-3 h-3" /> {lead.phone}
          </div>
        )}
        {lead.email && (
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Mail className="w-3 h-3" /> {lead.email}
          </div>
        )}
      </div>
      {lead.unitNumber && (
        <p className="text-xs text-muted-foreground">Unit {lead.unitNumber}</p>
      )}
      {followUpBadge(lead.nextFollowUpDate)}
    </button>
  );
}

export default function Pipeline() {
  const currentUser = useQuery(api.users.getCurrentUser);
  const locations = useQuery(api.locations.list);
  const isCorporate = currentUser?.role === "corporate";
  const { filterValue: locationFilter, setFilter: setLocationFilter } = useHomeCommunity();
  const leads = useQuery(
    api.leads.list,
    isCorporate && locationFilter !== "all" ? { locationId: locationFilter as Id<"locations"> } : {},
  );
  const needsFollowUp = useQuery(api.leads.needsFollowUp, {});
  const [today] = useState(() => localDay(new Date()));
  const scores = useQuery(
    api.salesIntel.listScores,
    isCorporate && locationFilter !== "all" ? { today, locationId: locationFilter as Id<"locations"> } : { today },
  );
  const [addState, setAddOpen] = useState(false);
  const [linkedNew, clearLinkedNew] = useLinkParam("new");
  const addOpen = addState || linkedNew !== null;
  const [defaultStage, setDefaultStage] = useState<Doc<"leads">["stage"]>("inquiry");

  if (leads === undefined) {
    return (
      <div className="p-6 space-y-4">
        <Skeleton className="h-8 w-40" />
        <div className="flex gap-4 overflow-x-auto pb-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="shrink-0 w-64 space-y-3">
              <Skeleton className="h-7 w-32" />
              {Array.from({ length: 2 }).map((_, j) => <Skeleton key={j} className="h-24 w-full" />)}
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      <div className="px-6 py-4 border-b flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="font-serif text-2xl font-semibold tracking-tight">Pipeline</h1>
          <p className="text-sm text-muted-foreground mt-1">{plural(leads.filter(l => !["moved_out"].includes(l.stage)).length, "active lead")}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {isCorporate && locations && locations.length > 0 && (
            <Select value={locationFilter} onValueChange={setLocationFilter}>
              <SelectTrigger className="w-40">
                <SelectValue placeholder="Location" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Locations</SelectItem>
                {locations.map((loc) => (
                  <SelectItem key={loc._id} value={loc._id}>{loc.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Button variant="secondary" size="sm" asChild>
            <a href="/visit" target="_blank" rel="noreferrer"><Globe className="w-4 h-4 mr-1.5" /> Booking Page</a>
          </Button>
          <Button variant="secondary" size="sm" asChild>
            <Link to="/sales-insights"><TrendingUp className="w-4 h-4 mr-1.5" /> Insights</Link>
          </Button>
          <Button variant="secondary" size="sm" asChild>
            <Link to="/campaigns"><Megaphone className="w-4 h-4 mr-1.5" /> Campaigns</Link>
          </Button>
          <Button variant="secondary" size="sm" asChild>
            <Link to="/lost-leads"><XCircle className="w-4 h-4 mr-1.5" /> Lost Leads</Link>
          </Button>
          <Button onClick={() => { setDefaultStage("inquiry"); setAddOpen(true); }} size="sm">
            <Plus className="w-4 h-4 mr-1.5" /> Add Lead
          </Button>
        </div>
      </div>

      {needsFollowUp !== undefined && needsFollowUp.length > 0 && (
        <div className="px-6 pt-4">
          <div className="flex items-center gap-2 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2">
            <AlertCircle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
            <p className="text-sm font-medium text-amber-700 dark:text-amber-400">
              {needsFollowUp.length} lead{needsFollowUp.length !== 1 ? "s" : ""} need{needsFollowUp.length === 1 ? "s" : ""} follow-up today or earlier
            </p>
          </div>
        </div>
      )}

      <div className="flex-1 overflow-x-auto p-6">
        <div className="flex gap-4 h-full min-w-max">
          {STAGES.map((stage) => {
            const stageLeads = leads
              .filter((l) => l.stage === stage.key)
              // Hottest leads first so reps know who to call next
              .sort((a, b) => (scores?.[b._id]?.score ?? -1) - (scores?.[a._id]?.score ?? -1));
            return (
              <div key={stage.key} className={cn("w-64 shrink-0 rounded-xl border flex flex-col", stage.color)}>
                <div className="px-3 py-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className={cn("w-2 h-2 rounded-full", stage.dot)} />
                    <span className="text-sm font-semibold tracking-tight">{stage.label}</span>
                    <span className="text-xs font-medium text-muted-foreground bg-background/70 rounded-full px-1.5 py-0.5 tabular-nums">{stageLeads.length}</span>
                  </div>
                  <button
                    onClick={() => { setDefaultStage(stage.key); setAddOpen(true); }}
                    className="w-6 h-6 rounded flex items-center justify-center hover:bg-background/70 transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-2">
                  {stageLeads.map((lead) => <LeadCard key={lead._id} lead={lead} score={scores?.[lead._id]} />)}
                  {stageLeads.length === 0 && (
                    <p className="text-xs text-muted-foreground text-center py-4">No leads</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <AddLeadDialog
        open={addOpen}
        onClose={() => { setAddOpen(false); if (linkedNew !== null) clearLinkedNew(); }}
        defaultStage={defaultStage}
      />
    </div>
  );
}
