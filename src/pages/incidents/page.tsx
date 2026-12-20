import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Authenticated } from "convex/react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription, EmptyContent } from "@/components/ui/empty";
import { AlertTriangle, ClipboardCheck, PlusCircle, ShieldCheck } from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils.ts";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import IncidentDialog from "./_components/incident-dialog.tsx";
import { IncidentStatusBadge, SeverityBadge } from "./_components/incident-badges.tsx";
import { SEVERITY_TONE, STATUS_TONES } from "@/lib/status-tones.ts";
import InvestigationSheet from "./_components/investigation-sheet.tsx";
import FallTrends from "./_components/fall-trends.tsx";
import type { Id } from "@/convex/_generated/dataModel.js";
import { INCIDENT_TYPE_LABELS, type IncidentType } from "@/convex/incidentTypes.ts";
import { UNRESOLVED } from "@/convex/incidentLogic.ts";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { useLinkParam } from "@/hooks/use-link-param.ts";

export type Incident = {
  _id: Id<"incidents">;
  _creationTime: number;
  leadId?: Id<"leads">;
  locationId?: Id<"locations">;
  residentName?: string;
  incidentType: IncidentType;
  severity: "low" | "moderate" | "high" | "critical";
  status: "open" | "under_review" | "closed";
  incidentDate: string;
  incidentTime?: string;
  location?: string;
  description: string;
  immediateAction?: string;
  witnesses?: string;
  injuryOccurred?: boolean;
  injuryDescription?: string;
  physicianNotified?: boolean;
  familyNotified?: boolean;
  followUpRequired?: boolean;
  followUpNotes?: string;
  resolvedAt?: string;
  assignedTo?: Id<"users">;
  assigneeName?: string | null;
  creatorName?: string | null;
  createdBy: Id<"users">;
  signedOffAt?: string;
  significantChange?: boolean;
  significantChangeId?: Id<"significant_changes">;
  apsReportNumber?: string;
  apsReportedAt?: string;
  apsReporterName?: string;
  lawEnforcementAgency?: string;
  lawEnforcementReportNumber?: string;
  investigation?: { completed: number; total: number; overdueActions: number };
};

export const TYPE_LABELS: Record<string, string> = INCIDENT_TYPE_LABELS;

const STATUS_FILTERS = [
  { value: "all", label: "All Statuses" },
  { value: UNRESOLVED, label: "Open + Under Review" },
  { value: "open", label: "Open" },
  { value: "under_review", label: "Under Review" },
  { value: "closed", label: "Closed" },
] as const;

export function IncidentCard({ incident, onEdit }: { incident: Incident; onEdit: () => void }) {
  return (
    <Card
      className={cn(
        "cursor-pointer hover:shadow-md transition-shadow",
        // A red outline only for the true alarms: unresolved high/critical incidents
        incident.status !== "closed" && SEVERITY_TONE[incident.severity] === "critical" && STATUS_TONES.critical.border,
      )}
      onClick={onEdit}
    >
      <CardContent className="p-4 space-y-2">
        <div className="flex items-start justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-semibold text-sm">{TYPE_LABELS[incident.incidentType]}</span>
            <SeverityBadge severity={incident.severity} />
            <IncidentStatusBadge status={incident.status} />
          </div>
          <span className="text-xs text-muted-foreground shrink-0">
            {format(new Date(incident.incidentDate), "MMM d, yyyy")}
            {incident.incidentTime ? ` at ${incident.incidentTime}` : ""}
          </span>
        </div>
        {incident.residentName && (
          <div className="text-sm font-medium">{incident.residentName}</div>
        )}
        {incident.location && (
          <div className="text-xs text-muted-foreground">Location: {incident.location}</div>
        )}
        <p className="text-sm text-muted-foreground line-clamp-2">{incident.description}</p>
        <div className="flex items-center gap-3 text-xs text-muted-foreground flex-wrap">
          {incident.injuryOccurred && <span className={cn("font-medium", STATUS_TONES.critical.text)}>Injury occurred</span>}
          {incident.physicianNotified && <span>Physician notified</span>}
          {incident.familyNotified && <span>Family notified</span>}
          {incident.assigneeName && <span>Assigned: {incident.assigneeName}</span>}
          {incident.investigation && (
            <span className={cn("ml-auto flex items-center gap-1.5 font-medium", incident.signedOffAt ? STATUS_TONES.success.text : "text-foreground")}>
              {incident.signedOffAt ? <ShieldCheck className="w-3.5 h-3.5" /> : <ClipboardCheck className="w-3.5 h-3.5" />}
              {incident.signedOffAt ? "Signed off" : `Investigation ${incident.investigation.completed}/${incident.investigation.total}`}
              {incident.investigation.overdueActions > 0 && (
                <span className={STATUS_TONES.critical.text}>· {incident.investigation.overdueActions} overdue</span>
              )}
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function IncidentsContent() {
  // The dashboard links here with ?status=unresolved (or a single status) to show exactly what it counted
  const [linkedStatus] = useLinkParam("status");
  const [statusFilter, setStatusFilter] = useState(() =>
    linkedStatus && STATUS_FILTERS.some((f) => f.value === linkedStatus) ? linkedStatus : "all",
  );
  const [typeFilter, setTypeFilter] = useState("all");
  const { filterValue: locationFilter, setFilter: setLocationFilter } = useHomeCommunity();
  const [dialogState, setDialogOpen] = useState(false);
  const [editItem, setEditItem] = useState<Incident | null>(null);
  // Quick actions link here with ?new=1 or ?new=fall
  const [linkedNew, clearLinkedNew] = useLinkParam("new");
  const dialogOpen = dialogState || linkedNew !== null;
  const linkedType = linkedNew && linkedNew in TYPE_LABELS ? linkedNew : undefined;
  const [pickedId, setInvestigatingId] = useState<Id<"incidents"> | null>(null);
  // Med Pass and readiness links open one incident with ?open=<id>
  const [linkedOpen, clearLinkedOpen] = useLinkParam("open");

  const currentUser = useQuery(api.users.getCurrentUser);
  const locations = useQuery(api.locations.list) ?? [];
  const isCorporate = currentUser?.role === "corporate";

  const scopedLocation = isCorporate && locationFilter !== "all" ? (locationFilter as Id<"locations">) : undefined;
  const incidents = useQuery(api.incidents.list, {
    status: statusFilter !== "all" ? statusFilter : undefined,
    incidentType: typeFilter !== "all" ? typeFilter : undefined,
    locationId: scopedLocation,
  });
  // Same query the dashboard uses, so the two pages always agree regardless of the filters below
  const counts = useQuery(api.incidents.statusCounts, { locationId: scopedLocation });

  const openCount = counts?.open ?? 0;
  const reviewCount = counts?.underReview ?? 0;
  const overdueActions = incidents?.reduce((n, i) => n + i.investigation.overdueActions, 0) ?? 0;
  // Only open a linked id that is really in this list, so a bad link can't break the page
  const investigatingId = pickedId ?? incidents?.find((i) => i._id === linkedOpen)?._id ?? null;
  const investigating = incidents?.find((i) => i._id === investigatingId);

  function openNew() { setEditItem(null); setDialogOpen(true); }
  function editReport() {
    if (!investigating) return;
    setEditItem(investigating as Incident);
    setInvestigatingId(null);
    setDialogOpen(true);
  }

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold">Incident Reports</h1>
          <p className="text-muted-foreground text-sm">Log incidents, investigate root causes, and track falls</p>
        </div>
        <Button onClick={openNew} className="cursor-pointer">
          <PlusCircle className="w-4 h-4 mr-2" /> New Incident
        </Button>
      </div>

      <Tabs defaultValue="reports" className="space-y-4">
        <TabsList>
          <TabsTrigger value="reports" className="cursor-pointer">Reports</TabsTrigger>
          <TabsTrigger value="falls" className="cursor-pointer">Fall trends</TabsTrigger>
        </TabsList>

        <TabsContent value="falls">
          <FallTrends locationId={isCorporate && locationFilter !== "all" ? (locationFilter as Id<"locations">) : undefined} />
        </TabsContent>

        <TabsContent value="reports" className="space-y-6">
      {/* Summary badges: click to show just those incidents */}
      <div className="flex gap-3 flex-wrap">
        <button
          type="button"
          onClick={() => setStatusFilter("open")}
          className="flex min-h-11 items-center gap-2 rounded-lg border px-4 py-2 text-sm cursor-pointer hover:bg-muted/50 transition-colors"
        >
          <span className={cn("w-2 h-2 rounded-full", STATUS_TONES.critical.dot)} />
          <span className="font-medium">{openCount}</span>
          <span className="text-muted-foreground">Open</span>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter("under_review")}
          className="flex min-h-11 items-center gap-2 rounded-lg border px-4 py-2 text-sm cursor-pointer hover:bg-muted/50 transition-colors"
        >
          <span className={cn("w-2 h-2 rounded-full", STATUS_TONES.warning.dot)} />
          <span className="font-medium">{reviewCount}</span>
          <span className="text-muted-foreground">Under Review</span>
        </button>
        {overdueActions > 0 && (
          <div className={cn("flex min-h-11 items-center gap-2 rounded-lg border px-4 py-2 text-sm", STATUS_TONES.critical.border)}>
            <span className={cn("w-2 h-2 rounded-full", STATUS_TONES.critical.dot)} />
            <span className="font-medium">{overdueActions}</span>
            <span className="text-muted-foreground">Overdue actions</span>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="flex gap-3 flex-wrap">
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-44 cursor-pointer"><SelectValue /></SelectTrigger>
          <SelectContent>
            {STATUS_FILTERS.map((f) => (
              <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            {Object.entries(TYPE_LABELS).map(([k, l]) => (
              <SelectItem key={k} value={k}>{l}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {isCorporate && (
          <Select value={locationFilter} onValueChange={setLocationFilter}>
            <SelectTrigger className="w-44"><SelectValue placeholder="All Locations" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Locations</SelectItem>
              {locations.map((l) => (
                <SelectItem key={l._id} value={l._id}>{l.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {/* List */}
      {incidents === undefined ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28 w-full" />)}
        </div>
      ) : incidents.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><AlertTriangle /></EmptyMedia>
            <EmptyTitle>No incidents found</EmptyTitle>
            <EmptyDescription>
              {statusFilter !== "all" || typeFilter !== "all"
                ? "No incidents match your filters"
                : "Log your first incident report"}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" onClick={openNew} className="cursor-pointer">New Incident</Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="space-y-3">
          {incidents.map((i) => (
            <IncidentCard key={i._id} incident={i as Incident} onEdit={() => setInvestigatingId(i._id)} />
          ))}
        </div>
      )}
        </TabsContent>
      </Tabs>

      <IncidentDialog
        key={editItem?._id ?? `new-${linkedType ?? ""}`}
        open={dialogOpen}
        onClose={() => { setDialogOpen(false); if (linkedNew !== null) clearLinkedNew(); }}
        initial={editItem}
        defaultType={linkedType}
      />
      <InvestigationSheet
        incidentId={investigatingId}
        onClose={() => { setInvestigatingId(null); if (linkedOpen !== null) clearLinkedOpen(); }}
        onEditReport={editReport}
      />
    </div>
  );
}

export default function IncidentsPage() {
  return (
    <Authenticated>
      <IncidentsContent />
    </Authenticated>
  );
}
