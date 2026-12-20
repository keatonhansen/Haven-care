import { useMemo, useState } from "react";
import { Authenticated, useQuery } from "convex/react";
import { format, parseISO, subDays } from "date-fns";
import { ClipboardList, FileStack, HandHeart, History, Pill, ShieldAlert, Users, Lock } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { localDay } from "@/lib/med-safety.ts";
import { exportSectionsPDF } from "@/lib/survey-export.ts";
import SectionView from "./_components/section-view.tsx";
import { auditSection, careSection, controlledSection, incidentSection, medicationSection, staffSection } from "./_lib/sections.ts";
import { runPdf } from "@/lib/pdf.ts";
import { usePermissions } from "@/hooks/use-permissions.ts";

const MAX_DAYS = 92;
const PRESETS = [
  { label: "Last 7 days", days: 7 },
  { label: "Last 30 days", days: 30 },
  { label: "Last 90 days", days: 90 },
];

/** UTC instant for local midnight of a YYYY-MM-DD day, optionally shifted by whole days */
function localMidnightIso(day: string, addDays = 0) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d + addDays).toISOString();
}

function SurveyReportsInner() {
  const currentUser = useQuery(api.users.getCurrentUser);
  const locations = useQuery(api.locations.list);
  const [today] = useState(() => localDay(new Date()));
  const [startDate, setStartDate] = useState(() => localDay(subDays(new Date(), 29)));
  const [endDate, setEndDate] = useState(today);
  const [locationFilter, setLocationFilter] = useState("all");
  const [tzOffsetMinutes] = useState(() => new Date().getTimezoneOffset());

  const role = currentUser?.role ?? "";
  const perms = usePermissions();
  const canView = perms.can("survey_reports", "edit");
  const canAudit = perms.can("survey_reports", "manage");
  const isCorporate = role === "corporate";
  const locationId = isCorporate && locationFilter !== "all" ? (locationFilter as Id<"locations">) : undefined;

  const span = (parseISO(endDate).getTime() - parseISO(startDate).getTime()) / 86_400_000 + 1;
  const rangeError = !startDate || !endDate ? "Pick a start and end date"
    : span < 1 ? "Start date must be before end date"
    : span > MAX_DAYS ? `Pick ${MAX_DAYS} days or less`
    : null;
  const ready = canView && !rangeError;
  const startIso = ready ? localMidnightIso(startDate) : "";
  const endIso = ready ? localMidnightIso(endDate, 1) : "";
  const year = Number(endDate.slice(0, 4)) || new Date().getFullYear();

  const meds = useQuery(api.surveyReports.getMedicationExceptions, ready ? { startDate, endDate, tzOffsetMinutes, locationId } : "skip");
  const counts = useQuery(api.surveyReports.getControlledCountReport, ready ? { startIso, endIso, locationId } : "skip");
  const care = useQuery(api.surveyReports.getCareExceptions, ready ? { startDate, endDate, tzOffsetMinutes, locationId } : "skip");
  const incidents = useQuery(api.surveyReports.getIncidentReport, ready ? { startDate, endDate, locationId } : "skip");
  const staff = useQuery(api.surveyReports.getStaffTrainingReport, canView ? { year, today, locationId } : "skip");
  const audit = useQuery(api.surveyReports.getAuditTrail, ready && canAudit ? { startIso, endIso } : "skip");

  const sections = useMemo(() => ({
    meds: meds ? medicationSection(meds) : undefined,
    counts: counts ? controlledSection(counts) : undefined,
    care: care ? careSection(care) : undefined,
    incidents: incidents ? incidentSection(incidents) : undefined,
    staff: staff ? staffSection(staff, year) : undefined,
    audit: audit ? auditSection(audit) : undefined,
  }), [meds, counts, care, incidents, staff, audit, year]);

  if (currentUser === undefined || !perms.loaded) {
    return <div className="p-6 max-w-7xl mx-auto space-y-4"><Skeleton className="h-12 w-80" /><Skeleton className="h-96 w-full" /></div>;
  }
  if (!canView) {
    return (
      <div className="p-6 max-w-xl mx-auto text-center py-20">
        <Lock className="w-10 h-10 mx-auto text-muted-foreground/50 mb-3" />
        <h2 className="font-semibold">Survey reports are restricted</h2>
        <p className="text-sm text-muted-foreground mt-1">Administrators, nursing and clinical leadership can view these reports.</p>
      </div>
    );
  }

  const locationName = locationId ? locations?.find((l) => l._id === locationId)?.name : isCorporate ? "All locations" : locations?.find((l) => l._id === currentUser?.locationId)?.name;
  const subtitle = `${format(parseISO(startDate), "MMM d, yyyy")} to ${format(parseISO(endDate), "MMM d, yyyy")}${locationName ? ` · ${locationName}` : ""}`;
  const preparedBy = currentUser?.name ?? currentUser?.email ?? "Staff";
  const packet = [sections.meds, sections.counts, sections.care, sections.incidents, sections.staff, ...(canAudit ? [sections.audit] : [])];
  const packetReady = packet.every((s) => s !== undefined);

  const tabs = [
    { value: "meds", label: "Medications", icon: Pill, section: sections.meds, truncated: meds?.truncated },
    { value: "counts", label: "Controlled Counts", icon: ClipboardList, section: sections.counts, truncated: counts?.truncated },
    { value: "care", label: "Personal Care", icon: HandHeart, section: sections.care, truncated: care?.truncated },
    { value: "incidents", label: "Incidents", icon: ShieldAlert, section: sections.incidents, truncated: incidents?.truncated },
    { value: "staff", label: "Staff Training", icon: Users, section: sections.staff, truncated: false },
    ...(canAudit ? [{ value: "audit", label: "Audit Trail", icon: History, section: sections.audit, truncated: audit?.truncated }] : []),
  ];

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><FileStack className="w-6 h-6 text-primary" /> Survey Reports</h1>
          <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
            Ready-to-hand documentation for state surveyors: medication exceptions, controlled counts, personal care, incidents, staff training and a full change history.
          </p>
        </div>
        <Button
          disabled={!packetReady || !!rangeError}
          onClick={() => runPdf(() => exportSectionsPDF("Survey Packet", subtitle, packet.filter((s) => s !== undefined), preparedBy))}
        >
          <FileStack className="w-4 h-4 mr-1.5" /> {packetReady || rangeError ? "Download full survey packet" : "Preparing packet..."}
        </Button>
      </div>

      <div className="flex items-end gap-3 flex-wrap border rounded-xl bg-card p-4">
        <div className="space-y-1">
          <Label className="text-xs">From</Label>
          <Input type="date" value={startDate} max={endDate} onChange={(e) => setStartDate(e.target.value)} className="w-40 h-9" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">To</Label>
          <Input type="date" value={endDate} max={today} onChange={(e) => setEndDate(e.target.value)} className="w-40 h-9" />
        </div>
        <div className="flex gap-1.5 flex-wrap">
          {PRESETS.map((p) => (
            <Button key={p.days} variant="ghost" size="sm" onClick={() => { setStartDate(localDay(subDays(new Date(), p.days - 1))); setEndDate(today); }}>
              {p.label}
            </Button>
          ))}
        </div>
        {isCorporate && locations && locations.length > 0 && (
          <div className="space-y-1 sm:ml-auto">
            <Label className="text-xs">Location</Label>
            <Select value={locationFilter} onValueChange={setLocationFilter}>
              <SelectTrigger className="w-48 h-9 cursor-pointer"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All locations</SelectItem>
                {locations.map((l) => <SelectItem key={l._id} value={l._id}>{l.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
        {rangeError && <p className="w-full text-xs text-destructive">{rangeError}</p>}
      </div>

      <Tabs defaultValue="meds">
        <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
          <TabsList className="w-max">
            {tabs.map((t) => (
              <TabsTrigger key={t.value} value={t.value} className="gap-1.5 cursor-pointer">
                <t.icon className="w-3.5 h-3.5" /> {t.label}
                {t.section && t.value !== "staff" && t.value !== "audit" && t.section.body.length > 0 && (
                  <span className="ml-0.5 text-[10px] font-semibold bg-destructive/10 text-destructive rounded px-1">{t.section.body.length}</span>
                )}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        {tabs.map((t) => (
          <TabsContent key={t.value} value={t.value} className="pt-4">
            {rangeError && t.value !== "staff" ? (
              <p className="text-sm text-muted-foreground py-8 text-center">{rangeError}</p>
            ) : (
              <SectionView section={t.section} subtitle={subtitle} preparedBy={preparedBy} truncated={t.truncated} />
            )}
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}

export default function SurveyReportsPage() {
  return (
    <Authenticated>
      <SurveyReportsInner />
    </Authenticated>
  );
}
