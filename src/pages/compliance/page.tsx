import { useState, useMemo } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Authenticated, Unauthenticated, AuthLoading } from "convex/react";
import { format, parseISO } from "date-fns";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Progress } from "@/components/ui/progress.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { cn } from "@/lib/utils.ts";
import { plural } from "@/lib/plural.ts";
import { toast } from "sonner";
import { Link, useSearchParams } from "react-router-dom";
import ChecklistTab from "./_components/checklist-tab.tsx";
import ComplianceCalendar from "./_components/compliance-calendar.tsx";
import SurveyReadinessWidget from "@/components/survey-readiness/survey-readiness-widget.tsx";
import PersonnelFiles from "./_components/personnel-files.tsx";
import { INCIDENT_TYPE_LABELS as SHARED_INCIDENT_LABELS } from "@/convex/incidentTypes.ts";
import {
  CheckCircle2, XCircle, AlertTriangle, FileText, ShieldAlert, ClipboardCheck,
  SquareCheckBig, TrendingUp, ChevronRight, Shield, Flame, BookOpen, User,
  AlertCircle, Clock, CalendarDays, RefreshCw, Info, ListChecks,
} from "lucide-react";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import AttachmentField from "@/components/scan/attachment-field.tsx";
import ScanViewLink from "@/components/scan/scan-view-link.tsx";
import { uploadFile } from "@/lib/upload-file.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

// ── Constants from backend (duplicated for frontend use) ─────────────────────
const UTAH_TRAINING_TOPICS = [
  { key: "abuse_neglect", label: "Abuse & Neglect Reporting", rule: "R432-270-9" },
  { key: "accident_prevention", label: "Accident Prevention & Safety", rule: "R432-270-9" },
  { key: "communication", label: "Communication Skills", rule: "R432-270-9" },
  { key: "dementia", label: "Dementia & Alzheimer's Care", rule: "R432-270-9" },
  { key: "first_aid", label: "First Aid & Emergency Procedures", rule: "R432-270-9" },
  { key: "housekeeping", label: "Housekeeping & Sanitation", rule: "R432-270-9" },
  { key: "medication_assistance", label: "Medication Assistance", rule: "R432-270-9" },
  { key: "nutrition", label: "Nutrition & Food Handling", rule: "R432-270-9" },
  { key: "personal_care", label: "Personal Care & ADLs", rule: "R432-270-9" },
  { key: "recognizing_illness", label: "Recognizing Illness & Health Changes", rule: "R432-270-9" },
  { key: "resident_rights", label: "Resident Rights", rule: "R432-270-9" },
  { key: "core_competency_review", label: "Core Competency Review", rule: "R432-270-9" },
];

const CERT_LABELS: Record<string, string> = {
  cna_license: "CNA License",
  cpr_first_aid: "CPR / First Aid",
  food_handler: "Food Handler Permit",
  background_check: "Background Check",
  tb_test: "TB Test",
  other: "Other",
};

const CERT_RULES: Record<string, string> = {
  cna_license: "R432-270-9 · 2-year renewal, 200 hrs worked",
  cpr_first_aid: "R432-270-26(1) · 1 certified staff on duty at all times",
  food_handler: "Utah Code 26B-7 · 3-year renewal",
  background_check: "R432-270-7 · Required before hire",
  tb_test: "R432-270-7 · Annual or per facility policy",
  other: "",
};

const CERT_TYPES = ["cna_license", "cpr_first_aid", "food_handler", "background_check", "tb_test", "other"] as const;
type CertType = typeof CERT_TYPES[number];

// ── Shared helpers ────────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; className: string }> = {
    current: { label: "Current", className: "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300" },
    expiring_soon: { label: "Expiring Soon", className: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300" },
    expired: { label: "Expired", className: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300" },
    pending: { label: "Pending", className: "bg-muted text-muted-foreground" },
  };
  const cfg = map[status] ?? map.pending;
  return <span className={cn("text-xs font-medium px-2 py-0.5 rounded-full", cfg.className)}>{cfg.label}</span>;
}

function RuleTag({ rule }: { rule?: string }) {
  if (!rule) return null;
  return (
    <span className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 px-2 py-0.5 rounded-full border border-blue-200 dark:border-blue-800">
      <Info className="w-3 h-3" />{rule}
    </span>
  );
}

// ── Overview tab (existing compliance) ───────────────────────────────────────

const INCIDENT_TYPE_LABELS: Record<string, string> = SHARED_INCIDENT_LABELS;

function SurveyReadinessCard({ score, checks }: { score: number; checks: Array<{ label: string; passed: boolean; detail: string; rule?: string }> }) {
  const color = score >= 90 ? "text-green-700" : score >= 70 ? "text-yellow-700" : "text-red-700";
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <TrendingUp className="w-4 h-4 text-primary" />
          Survey Readiness Score
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-4">
          <span className={cn("text-5xl font-bold", color)}>{score}%</span>
          <div className="flex-1">
            <Progress value={score} className="h-3" />
            <p className="text-xs text-muted-foreground mt-1">
              {checks.filter((c) => c.passed).length} of {checks.length} checks passing
            </p>
          </div>
        </div>
        <div className="space-y-2">
          {checks.map((check, i) => (
            <div key={i} className="flex items-start gap-2 text-sm">
              {check.passed ? (
                <CheckCircle2 className="w-4 h-4 text-green-700 mt-0.5 shrink-0" />
              ) : (
                <XCircle className="w-4 h-4 text-red-700 mt-0.5 shrink-0" />
              )}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className={cn("font-medium", check.passed ? "text-foreground" : "text-red-700 dark:text-red-400")}>
                    {check.label}
                  </p>
                  {check.rule && <RuleTag rule={check.rule} />}
                </div>
                <p className="text-muted-foreground text-xs">{check.detail}</p>
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function StatCard({ icon: Icon, label, value, variant = "default", href }: {
  icon: React.ElementType; label: string; value: number | string;
  variant?: "default" | "warning" | "danger" | "success"; href?: string;
}) {
  const colorMap = { default: "text-foreground", warning: "text-yellow-700", danger: "text-red-700", success: "text-green-700" };
  const content = (
    <Card className={cn("transition-colors", href && "hover:border-primary cursor-pointer")}>
      <CardContent className="pt-5 pb-4">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-muted"><Icon className="w-4 h-4 text-muted-foreground" /></div>
          <div>
            <p className={cn("text-2xl font-bold", colorMap[variant])}>{value}</p>
            <p className="text-xs text-muted-foreground">{label}</p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
  return href ? <Link to={href}>{content}</Link> : content;
}

function OverviewTab() {
  const currentUser = useQuery(api.users.getCurrentUser);
  const locations = useQuery(api.locations.list) ?? [];
  const isCorporate = currentUser?.role === "corporate";
  const { filterValue: locationFilter, setFilter: setLocationFilter } = useHomeCommunity();
  const data = useQuery(api.compliance.getDashboard, {
    locationId: isCorporate && locationFilter !== "all" ? (locationFilter as Id<"locations">) : undefined,
  });
  const staffData = useQuery(api.staffCompliance.getStaffComplianceOverview, {});

  if (!data || !staffData) {
    return <div className="space-y-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-32 w-full" />)}</div>;
  }

  const { documentCompliance, incidentSummary, assessmentCompliance, taskCompliance } = data;

  // Merge survey checks from both
  const residentChecks = data.surveyReadiness.checks;
  const staffChecks = staffData.surveyChecks;
  const allChecks = [...residentChecks, ...staffChecks];
  const passedCount = allChecks.filter((c) => c.passed).length;
  const score = allChecks.length > 0 ? Math.round((passedCount / allChecks.length) * 100) : 100;

  return (
    <div className="space-y-6">
      {isCorporate && (
        <div className="flex justify-end">
          <Select value={locationFilter} onValueChange={setLocationFilter}>
            <SelectTrigger className="w-48"><SelectValue placeholder="All Locations" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Locations</SelectItem>
              {locations.map((l) => (
                <SelectItem key={l._id} value={l._id}>{l.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <SurveyReadinessWidget locationId={isCorporate && locationFilter !== "all" ? (locationFilter as Id<"locations">) : undefined} />

      {/* Alerts banner */}
      {(staffData.expiredCerts.length > 0 || staffData.orientationOverdue.length > 0) && (
        <div className="flex items-start gap-3 p-4 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-xl">
          <AlertCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-semibold text-red-700 dark:text-red-400">Action Required</p>
            <ul className="mt-1 space-y-0.5 text-red-700 dark:text-red-400">
              {staffData.expiredCerts.length > 0 && (
                <li>{staffData.expiredCerts.length} expired staff certification(s) — see Certifications tab</li>
              )}
              {staffData.orientationOverdue.length > 0 && (
                <li>{staffData.orientationOverdue.length} overdue staff orientation(s) — see Training tab</li>
              )}
            </ul>
          </div>
        </div>
      )}

      {/* KPI grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard icon={FileText} label="Missing Required Docs" value={documentCompliance.totalMissingDocs}
          variant={documentCompliance.totalMissingDocs > 0 ? "danger" : "success"} href="/documents" />
        <StatCard icon={FileText} label="Unsigned Documents" value={documentCompliance.totalUnsignedDocs}
          variant={documentCompliance.totalUnsignedDocs > 0 ? "warning" : "success"} href="/documents" />
        <StatCard icon={ShieldAlert} label="Open Incidents" value={incidentSummary.openIncidents}
          variant={incidentSummary.criticalIncidents > 0 ? "danger" : incidentSummary.openIncidents > 0 ? "warning" : "success"} href="/incidents" />
        <StatCard icon={AlertTriangle} label="Critical Incidents" value={incidentSummary.criticalIncidents}
          variant={incidentSummary.criticalIncidents > 0 ? "danger" : "success"} href="/incidents" />
        <StatCard icon={ClipboardCheck} label="Overdue Assessments" value={assessmentCompliance.overdueAssessments}
          variant={assessmentCompliance.overdueAssessments > 0 ? "danger" : "success"} />
        <StatCard icon={ClipboardCheck} label="Assessments Due This Week" value={assessmentCompliance.assessmentsDueThisWeek}
          variant={assessmentCompliance.assessmentsDueThisWeek > 0 ? "warning" : "default"} />
        <StatCard icon={Shield} label="Expired Certs" value={staffData.expiredCerts.length}
          variant={staffData.expiredCerts.length > 0 ? "danger" : "success"} />
        <StatCard icon={Flame} label="Fire Drill Status" value={`${staffData.firedrillCompliance.completed}/${staffData.firedrillCompliance.required}`}
          variant={staffData.firedrillCompliance.completed < staffData.firedrillCompliance.required ? "warning" : "success"} />
      </div>

      {/* Survey readiness + doc compliance */}
      <div className="grid md:grid-cols-2 gap-6">
        <SurveyReadinessCard score={score} checks={allChecks} />

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <FileText className="w-4 h-4 text-primary" />
              Document Compliance by Resident
            </CardTitle>
          </CardHeader>
          <CardContent>
            {documentCompliance.residentBreakdown.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <CheckCircle2 className="w-8 h-8 text-green-700 mb-2" />
                <p className="font-medium text-green-700 dark:text-green-400">All residents compliant</p>
                <p className="text-xs text-muted-foreground mt-1">{documentCompliance.totalResidents} resident(s) — all required docs on file</p>
              </div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {documentCompliance.residentBreakdown.map((r) => (
                  <Link key={r.leadId} to={`/residents/${r.leadId}`}
                    className="flex items-center justify-between p-2 rounded-lg hover:bg-muted transition-colors text-sm">
                    <div className="flex items-center gap-2 min-w-0">
                      <ChevronRight className="w-3 h-3 text-muted-foreground shrink-0" />
                      <span className="font-medium truncate">{r.residentName}</span>
                    </div>
                    <div className="flex gap-1.5 shrink-0 ml-2">
                      {r.missingDocs > 0 && <Badge variant="destructive" className="text-xs">{r.missingDocs} missing</Badge>}
                      {r.unsignedDocs > 0 && <Badge variant="secondary" className="text-xs bg-yellow-100 text-yellow-800">{r.unsignedDocs} unsigned</Badge>}
                    </div>
                  </Link>
                ))}
              </div>
            )}
            <div className="mt-3 pt-3 border-t flex justify-between text-xs text-muted-foreground">
              <span>{plural(documentCompliance.totalResidents, "total resident")}</span>
              <span>{documentCompliance.residentsWithMissingDocs} with issues</span>
            </div>
          </CardContent>
        </Card>

        {/* Incident Summary */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldAlert className="w-4 h-4 text-primary" />
              Open Incidents by Type
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {Object.keys(incidentSummary.incidentsByType).length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <CheckCircle2 className="w-8 h-8 text-green-700 mb-2" />
                <p className="font-medium text-green-700 dark:text-green-400">No open incidents</p>
              </div>
            ) : (
              <div className="space-y-2">
                {Object.entries(incidentSummary.incidentsByType).map(([type, count]) => (
                  <div key={type} className="flex items-center gap-3 text-sm">
                    <span className="w-36 text-muted-foreground">{INCIDENT_TYPE_LABELS[type] ?? type}</span>
                    <div className="flex-1 bg-muted rounded-full h-2 overflow-hidden">
                      <div className="h-2 rounded-full bg-primary" style={{ width: `${Math.round((count / Object.values(incidentSummary.incidentsByType).reduce((a, b) => a + b, 0)) * 100)}%` }} />
                    </div>
                    <span className="w-6 text-right font-medium">{count}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Assessment */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ClipboardCheck className="w-4 h-4 text-primary" />
              Assessment Overview
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {[
              { label: "Overdue assessments", value: assessmentCompliance.overdueAssessments, variant: assessmentCompliance.overdueAssessments > 0 ? "danger" : "success" },
              { label: "Pending assessments", value: assessmentCompliance.pendingAssessments, variant: "default" as const },
              { label: "Due this week", value: assessmentCompliance.assessmentsDueThisWeek, variant: assessmentCompliance.assessmentsDueThisWeek > 0 ? "warning" : "default" },
              { label: "Residents never assessed", value: assessmentCompliance.residentsMissingAssessments, variant: assessmentCompliance.residentsMissingAssessments > 0 ? "danger" : "success" },
            ].map((row) => (
              <div key={row.label} className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">{row.label}</span>
                <span className={cn("font-semibold",
                  row.variant === "danger" ? "text-red-700" : row.variant === "warning" ? "text-yellow-700" :
                    row.variant === "success" ? "text-green-700" : "text-foreground")}>
                  {row.value}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

// ── Certifications Tab ────────────────────────────────────────────────────────

type CertDoc = {
  _id: Id<"staff_certifications">;
  userId: Id<"users">;
  type: CertType;
  certNumber?: string;
  issuedDate?: string;
  expiryDate?: string;
  issuingBody?: string;
  notes?: string;
  status: string;
  storageId?: Id<"_storage">;
  fileName?: string;
};

function CertFormDialog({ staffList, existing, prefillUserId, onClose }: {
  staffList: Array<{ _id: Id<"users">; name?: string }>;
  existing?: CertDoc;
  prefillUserId?: Id<"users">;
  onClose: () => void;
}) {
  const [userId, setUserId] = useState<string>(existing?.userId ?? prefillUserId ?? "");
  const [type, setType] = useState<CertType>(existing?.type ?? "cna_license");
  const [certNumber, setCertNumber] = useState(existing?.certNumber ?? "");
  const [issuedDate, setIssuedDate] = useState(existing?.issuedDate ?? "");
  const [expiryDate, setExpiryDate] = useState(existing?.expiryDate ?? "");
  const [issuingBody, setIssuingBody] = useState(existing?.issuingBody ?? "");
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [file, setFile] = useState<File | null>(null);

  const upsert = useMutation(api.staffCompliance.upsertCertification);
  const getUploadUrl = useMutation(api.documents.generateUploadUrl);
  const existingUrl = useQuery(api.documents.getFileUrl, existing?.storageId ? { storageId: existing.storageId } : "skip");
  const staffName = staffList.find((u) => u._id === userId)?.name;

  const handleSave = async () => {
    if (!userId) { toast.error("Select a staff member"); return; }
    setSaving(true);
    try {
      const storageId = file ? await uploadFile(getUploadUrl, file) : undefined;
      await upsert({
        userId: userId as Id<"users">,
        type,
        certNumber: certNumber || undefined,
        issuedDate: issuedDate || undefined,
        expiryDate: expiryDate || undefined,
        issuingBody: issuingBody || undefined,
        notes: notes || undefined,
        storageId,
        fileName: file?.name,
        existingId: existing?._id,
      });
      toast.success(existing ? "Certification updated" : "Certification added");
      onClose();
    } catch (err) { toast.error(errorText(err, "Failed to save")); }
    finally { setSaving(false); }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>{existing ? "Edit Certification" : "Add Certification"}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Staff Member *</Label>
            <Select value={userId} onValueChange={setUserId} disabled={!!prefillUserId && !existing}>
              <SelectTrigger><SelectValue placeholder="Select staff..." /></SelectTrigger>
              <SelectContent>
                {staffList.map((u) => <SelectItem key={u._id} value={u._id}>{u.name ?? u._id}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Certification Type *</Label>
            <Select value={type} onValueChange={(v) => setType(v as CertType)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {CERT_TYPES.map((t) => <SelectItem key={t} value={t}>{CERT_LABELS[t]}</SelectItem>)}
              </SelectContent>
            </Select>
            {CERT_RULES[type] && <p className="text-xs text-muted-foreground">{CERT_RULES[type]}</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Issued Date</Label>
              <Input type="date" value={issuedDate} onChange={(e) => setIssuedDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Expiry Date</Label>
              <Input type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Certificate / License #</Label>
            <Input value={certNumber} onChange={(e) => setCertNumber(e.target.value)} placeholder="e.g. UT-12345678" />
          </div>
          <div className="space-y-1.5">
            <Label>Issuing Body</Label>
            <Input value={issuingBody} onChange={(e) => setIssuingBody(e.target.value)} placeholder="e.g. Utah DOPL" />
          </div>
          <div className="space-y-1.5">
            <Label>Notes</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          </div>
          <div className="space-y-1.5">
            <Label>Copy of document</Label>
            <AttachmentField
              file={file}
              onChange={setFile}
              existingName={existing?.fileName}
              existingUrl={existingUrl}
              scanLabel={`${staffName ?? "Staff"} ${CERT_LABELS[type]}`}
            />
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose} className="flex-1 cursor-pointer">Cancel</Button>
            <Button onClick={handleSave} disabled={saving} className="flex-1 cursor-pointer">{saving ? (file ? "Uploading..." : "Saving...") : "Save"}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CertificationsTab() {
  const { homeId } = useHomeCommunity();
  const overview = useQuery(api.staffCompliance.getStaffComplianceOverview, {});
  const allCerts = useQuery(api.staffCompliance.listCertifications, {});
  const allUsers = useQuery(api.users.listAll, {});
  const staffDocs = useQuery(api.scanInbox.listStaffDocuments, { locationId: homeId }) ?? [];
  const [showForm, setShowForm] = useState(false);
  const [editCert, setEditCert] = useState<CertDoc | null>(null);
  const [selectedStaff, setSelectedStaff] = useState<string>("all");
  const deleteCert = useMutation(api.staffCompliance.deleteCertification);

  if (!overview || !allCerts || !allUsers) return <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}</div>;

  const staffList = allUsers.filter((u) => u.isActive !== false && u.name);
  const certMap = new Map<string, CertDoc[]>();
  for (const cert of allCerts) {
    const uid = cert.userId as string;
    if (!certMap.has(uid)) certMap.set(uid, []);
    certMap.get(uid)!.push(cert as CertDoc);
  }

  const visibleStaff = selectedStaff === "all" ? staffList : staffList.filter((u) => u._id === selectedStaff);

  return (
    <div className="space-y-6">
      {/* Alerts */}
      {(overview.expiredCerts.length > 0 || overview.expiringSoonCerts.length > 0) && (
        <div className="space-y-2">
          {overview.expiredCerts.length > 0 && (
            <div className="p-3 bg-red-50 dark:bg-red-950/30 border border-red-200 rounded-xl text-sm">
              <p className="font-semibold text-red-700 dark:text-red-400 flex items-center gap-1.5 mb-1">
                <XCircle className="w-4 h-4" /> {overview.expiredCerts.length} Expired Certification(s)
              </p>
              <ul className="space-y-0.5 text-red-700 dark:text-red-400">
                {overview.expiredCerts.map((c, i) => (
                  <li key={i}>{c.staffName} — {CERT_LABELS[c.certType] ?? c.certType} · expired {format(parseISO(c.expiryDate), "MMM d, yyyy")} ({c.daysOverdue}d overdue)</li>
                ))}
              </ul>
            </div>
          )}
          {overview.expiringSoonCerts.length > 0 && (
            <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 rounded-xl text-sm">
              <p className="font-semibold text-amber-700 dark:text-amber-400 flex items-center gap-1.5 mb-1">
                <Clock className="w-4 h-4" /> {overview.expiringSoonCerts.length} Expiring Soon (within 60 days)
              </p>
              <ul className="space-y-0.5 text-amber-700 dark:text-amber-400">
                {overview.expiringSoonCerts.map((c, i) => (
                  <li key={i}>{c.staffName} — {CERT_LABELS[c.certType] ?? c.certType} · expires {format(parseISO(c.expiryDate), "MMM d, yyyy")} ({c.daysLeft}d left)</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* CPR coverage note */}
      <div className={cn("flex items-center gap-2 p-3 rounded-xl border text-sm",
        overview.cprCoverageOk ? "bg-green-50 dark:bg-green-950/20 border-green-200" : "bg-red-50 dark:bg-red-950/30 border-red-200")}>
        {overview.cprCoverageOk
          ? <CheckCircle2 className="w-4 h-4 text-green-700 shrink-0" />
          : <XCircle className="w-4 h-4 text-red-700 shrink-0" />}
        <span className={overview.cprCoverageOk ? "text-green-700 dark:text-green-400" : "text-red-700 dark:text-red-400"}>
          {overview.cprCoverageOk
            ? "CPR/First Aid coverage: at least 1 staff with current certification on file"
            : "⚠ No staff with current CPR certification — R432-270-4 requires 1 certified on duty at all times"}
        </span>
        <RuleTag rule="R432-270-4" />
      </div>

      {/* Controls */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <Select value={selectedStaff} onValueChange={setSelectedStaff}>
          <SelectTrigger className="w-48"><SelectValue placeholder="All staff" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Staff</SelectItem>
            {staffList.map((u) => <SelectItem key={u._id} value={u._id}>{u.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button size="sm" onClick={() => { setEditCert(null); setShowForm(true); }}>+ Add Certification</Button>
      </div>

      {/* Staff cert table */}
      {visibleStaff.map((u) => {
        const certs = certMap.get(u._id) ?? [];
        const missingTypes = CERT_TYPES.filter((t) => t !== "other" && !certs.find((c) => c.type === t));
        return (
          <Card key={u._id}>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <User className="w-4 h-4 text-muted-foreground" />
                {u.name}
                {u.role && <Badge variant="outline" className="text-xs capitalize">{u.role}</Badge>}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {certs.length === 0 && missingTypes.length === 0 ? (
                <p className="text-sm text-muted-foreground">No certifications recorded</p>
              ) : (
                <>
                  {certs.map((cert) => (
                    <div key={cert._id} className="flex items-center justify-between py-2 border-b last:border-0 gap-3 flex-wrap">
                      <div className="flex items-center gap-3 flex-wrap">
                        <span className="font-medium text-sm">{CERT_LABELS[cert.type]}</span>
                        <StatusBadge status={cert.status} />
                        {cert.certNumber && <span className="text-xs text-muted-foreground">#{cert.certNumber}</span>}
                        {cert.expiryDate && (
                          <span className="text-xs text-muted-foreground">
                            Expires {format(parseISO(cert.expiryDate), "MMM d, yyyy")}
                          </span>
                        )}
                        {cert.storageId && <ScanViewLink storageId={cert.storageId} fileName={cert.fileName} />}
                      </div>
                      <div className="flex gap-1.5 shrink-0">
                        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => { setEditCert(cert); setShowForm(true); }}>Edit</Button>
                        <Button variant="ghost" size="sm" className="h-7 text-xs text-red-700 hover:text-red-700"
                          onClick={async () => { await deleteCert({ id: cert._id }); toast.success("Removed"); }}>
                          Remove
                        </Button>
                      </div>
                    </div>
                  ))}
                  {missingTypes.length > 0 && (
                    <div className="pt-2 space-y-1">
                      <p className="text-xs text-muted-foreground font-medium">Not on file:</p>
                      <div className="flex flex-wrap gap-1.5">
                        {missingTypes.map((t) => (
                          <button key={t} onClick={() => { setEditCert(null); setShowForm(true); }}
                            className="text-xs px-2 py-0.5 border border-dashed border-muted-foreground/40 rounded-full text-muted-foreground hover:border-primary hover:text-primary cursor-pointer transition-colors">
                            + {CERT_LABELS[t]}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
              <PersonnelFiles docs={staffDocs.filter((d) => d.userId === u._id)} />
            </CardContent>
          </Card>
        );
      })}

      {(showForm || editCert) && (
        <CertFormDialog
          staffList={staffList}
          existing={editCert ?? undefined}
          onClose={() => { setShowForm(false); setEditCert(null); }}
        />
      )}
    </div>
  );
}

// ── Training Tab ──────────────────────────────────────────────────────────────

type TopicState = {
  isComplete: boolean;
  completedDate: string;
  hoursCompleted: string;
  trainerName: string;
  notes: string;
  existingId?: Id<"staff_training">;
};

function TrainingDialog({ userId, staffName, year, existingTopics, onClose }: {
  userId: Id<"users">;
  staffName: string;
  year: number;
  existingTopics: Array<{ _id: Id<"staff_training">; topic: string; completedDate?: string; hoursCompleted?: number; trainerName?: string; notes?: string; isComplete: boolean }>;
  onClose: () => void;
}) {
  const [topicStates, setTopicStates] = useState<Record<string, TopicState>>(() => {
    const init: Record<string, TopicState> = {};
    for (const topic of UTAH_TRAINING_TOPICS) {
      const existing = existingTopics.find((t) => t.topic === topic.key);
      init[topic.key] = {
        isComplete: existing?.isComplete ?? false,
        completedDate: existing?.completedDate ?? "",
        hoursCompleted: existing?.hoursCompleted?.toString() ?? "",
        trainerName: existing?.trainerName ?? "",
        notes: existing?.notes ?? "",
        existingId: existing?._id,
      };
    }
    return init;
  });

  const [saving, setSaving] = useState(false);
  const upsert = useMutation(api.staffCompliance.upsertTraining);

  const handleSave = async () => {
    setSaving(true);
    try {
      for (const topic of UTAH_TRAINING_TOPICS) {
        const state = topicStates[topic.key];
        await upsert({
          userId,
          year,
          topic: topic.key,
          completedDate: state.completedDate || undefined,
          hoursCompleted: state.hoursCompleted ? parseFloat(state.hoursCompleted) : undefined,
          trainerName: state.trainerName || undefined,
          notes: state.notes || undefined,
          isComplete: state.isComplete,
          existingId: state.existingId,
        });
      }
      toast.success("Training records saved");
      onClose();
    } catch { toast.error("Failed to save training"); }
    finally { setSaving(false); }
  };

  const completedCount = Object.values(topicStates).filter((s: TopicState) => s.isComplete).length;

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Annual Training — {staffName} ({year})</DialogTitle>
        </DialogHeader>
        <div className="space-y-1 mb-4">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">{completedCount}/{UTAH_TRAINING_TOPICS.length} topics complete</span>
          </div>
          <Progress value={(completedCount / UTAH_TRAINING_TOPICS.length) * 100} className="h-2" />
        </div>
        <div className="space-y-3">
          {UTAH_TRAINING_TOPICS.map((topic) => {
            const state = topicStates[topic.key];
            return (
              <div key={topic.key} className={cn("border rounded-xl p-3 space-y-2 transition-colors", state.isComplete ? "border-green-200 dark:border-green-800 bg-green-50/50 dark:bg-green-950/20" : "")}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <input type="checkbox" checked={state.isComplete} id={`topic-${topic.key}`}
                      onChange={(e) => setTopicStates((prev) => ({ ...prev, [topic.key]: { ...prev[topic.key], isComplete: e.target.checked } }))}
                      className="w-4 h-4 rounded cursor-pointer" />
                    <label htmlFor={`topic-${topic.key}`} className="font-medium text-sm cursor-pointer">{topic.label}</label>
                  </div>
                  <RuleTag rule={topic.rule} />
                </div>
                {state.isComplete && (
                  <div className="grid grid-cols-3 gap-2 pl-6">
                    <div className="space-y-1">
                      <Label className="text-xs">Date Completed</Label>
                      <Input type="date" value={state.completedDate}
                        onChange={(e) => setTopicStates((prev) => ({ ...prev, [topic.key]: { ...prev[topic.key], completedDate: e.target.value } }))}
                        className="h-7 text-xs" />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Hours</Label>
                      <Input type="number" value={state.hoursCompleted} placeholder="0.5"
                        onChange={(e) => setTopicStates((prev) => ({ ...prev, [topic.key]: { ...prev[topic.key], hoursCompleted: e.target.value } }))}
                        className="h-7 text-xs" />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Trainer</Label>
                      <Input value={state.trainerName} placeholder="Name"
                        onChange={(e) => setTopicStates((prev) => ({ ...prev, [topic.key]: { ...prev[topic.key], trainerName: e.target.value } }))}
                        className="h-7 text-xs" />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="flex gap-2 pt-2 sticky bottom-0 bg-background pb-1">
          <Button variant="outline" onClick={onClose} className="flex-1">Cancel</Button>
          <Button onClick={handleSave} disabled={saving} className="flex-1">{saving ? "Saving..." : "Save Training"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function OrientationDialog({ userId, staffName, existing, onClose }: {
  userId: Id<"users">;
  staffName: string;
  existing?: { _id: Id<"staff_orientation">; hireDate: string; orientationCompletedDate?: string; coreTrainingRequired: boolean; coreTrainingHoursCompleted?: number; coreTrainingCompletedDate?: string; notes?: string };
  onClose: () => void;
}) {
  const [hireDate, setHireDate] = useState(existing?.hireDate ?? "");
  const [orientationCompleted, setOrientationCompleted] = useState(existing?.orientationCompletedDate ?? "");
  const [coreRequired, setCoreRequired] = useState(existing?.coreTrainingRequired ?? true);
  const [coreHours, setCoreHours] = useState(existing?.coreTrainingHoursCompleted?.toString() ?? "");
  const [coreCompleted, setCoreCompleted] = useState(existing?.coreTrainingCompletedDate ?? "");
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const upsert = useMutation(api.staffCompliance.upsertOrientation);

  const handleSave = async () => {
    if (!hireDate) { toast.error("Hire date required"); return; }
    setSaving(true);
    try {
      await upsert({
        userId,
        hireDate,
        orientationCompletedDate: orientationCompleted || undefined,
        coreTrainingRequired: coreRequired,
        coreTrainingHoursCompleted: coreHours ? parseFloat(coreHours) : undefined,
        coreTrainingCompletedDate: coreCompleted || undefined,
        notes: notes || undefined,
        existingId: existing?._id,
      });
      toast.success("Orientation record saved");
      onClose();
    } catch { toast.error("Failed to save"); }
    finally { setSaving(false); }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Orientation — {staffName}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="p-3 bg-blue-50 dark:bg-blue-950/30 rounded-lg text-xs text-blue-700 dark:text-blue-300">
            <RuleTag rule="R432-270-9" /> Orientation must be completed within 30 days of hire. Non-CNAs require 16 hours of documented one-on-one job training.
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Hire Date *</Label>
              <Input type="date" value={hireDate} onChange={(e) => setHireDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Orientation Completed</Label>
              <Input type="date" value={orientationCompleted} onChange={(e) => setOrientationCompleted(e.target.value)} />
            </div>
          </div>
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <input type="checkbox" id="coreRequired" checked={coreRequired}
                onChange={(e) => setCoreRequired(e.target.checked)} className="w-4 h-4 cursor-pointer" />
              <label htmlFor="coreRequired" className="text-sm cursor-pointer">16-hr core competency required (non-CNA)</label>
            </div>
          </div>
          {coreRequired && (
            <div className="grid grid-cols-2 gap-3 pl-6">
              <div className="space-y-1.5">
                <Label>Hours Completed</Label>
                <Input type="number" value={coreHours} placeholder="0" onChange={(e) => setCoreHours(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Completion Date</Label>
                <Input type="date" value={coreCompleted} onChange={(e) => setCoreCompleted(e.target.value)} />
              </div>
            </div>
          )}
          <div className="space-y-1.5">
            <Label>Notes</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose} className="flex-1">Cancel</Button>
            <Button onClick={handleSave} disabled={saving} className="flex-1">{saving ? "Saving..." : "Save"}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function TrainingTab() {
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const [trainingStaff, setTrainingStaff] = useState<{ userId: Id<"users">; staffName: string } | null>(null);
  const [orientationStaff, setOrientationStaff] = useState<{ userId: Id<"users">; staffName: string } | null>(null);
  const overview = useQuery(api.staffCompliance.getStaffComplianceOverview, {});
  const allUsers = useQuery(api.users.listAll, {});

  if (!overview || !allUsers) return <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}</div>;

  const staffList = allUsers.filter((u) => u.isActive !== false && u.name);

  return (
    <div className="space-y-6">
      {/* Overdue orientations */}
      {overview.orientationOverdue.length > 0 && (
        <div className="p-3 bg-red-50 dark:bg-red-950/30 border border-red-200 rounded-xl text-sm">
          <p className="font-semibold text-red-700 dark:text-red-400 flex items-center gap-1.5 mb-1">
            <AlertCircle className="w-4 h-4" /> {overview.orientationOverdue.length} Overdue Orientation(s)
          </p>
          <ul className="space-y-0.5 text-red-700 dark:text-red-400">
            {overview.orientationOverdue.map((o, i) => (
              <li key={i}>{o.staffName} — due {format(parseISO(o.dueDate), "MMM d, yyyy")}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Orientation section */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-primary" />
            New-Hire Orientation
            <RuleTag rule="R432-270-9" />
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-xs text-muted-foreground mb-3">Must be completed within 30 days of hire. Non-CNAs require 16 hrs documented one-on-one job training.</p>
          <div className="space-y-2">
            {staffList.map((u) => (
              <div key={u._id} className="flex items-center justify-between py-1.5 border-b last:border-0">
                <span className="text-sm font-medium">{u.name}</span>
                <Button variant="outline" size="sm" className="h-7 text-xs"
                  onClick={() => setOrientationStaff({ userId: u._id as Id<"users">, staffName: u.name ?? "" })}>
                  Manage
                </Button>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Annual training */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h3 className="font-semibold">Annual In-Service Training</h3>
          <p className="text-sm text-muted-foreground">Utah R432-270-9 — 12 required topics per staff per year</p>
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" onClick={() => setYear((y) => y - 1)}>◀ {year - 1}</Button>
          <span className="px-3 py-1.5 bg-primary/10 text-primary text-sm font-medium rounded-lg">{year}</span>
          <Button variant="ghost" size="sm" onClick={() => setYear((y) => y + 1)} disabled={year >= currentYear}>
            {year + 1} ▶
          </Button>
        </div>
      </div>

      <div className="space-y-3">
        {overview.trainingByStaff.map((s) => {
          const pct = Math.round((s.topicsComplete / s.topicsTotal) * 100);
          const complete = s.topicsComplete >= s.topicsTotal;
          return (
            <Card key={s.userId}>
              <CardContent className="pt-4 pb-3">
                <div className="flex items-center justify-between gap-3 mb-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-sm">{s.staffName}</span>
                    {complete
                      ? <Badge className="text-xs bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300">Complete</Badge>
                      : <Badge variant="outline" className="text-xs text-amber-700 border-amber-300">{s.topicsComplete}/{s.topicsTotal}</Badge>}
                  </div>
                  <Button variant="outline" size="sm" className="h-7 text-xs"
                    onClick={() => setTrainingStaff({ userId: s.userId as Id<"users">, staffName: s.staffName })}>
                    Manage Topics
                  </Button>
                </div>
                <Progress value={pct} className="h-1.5" />
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Required topics reference */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <Info className="w-4 h-4 text-primary" />
            Utah R432-270-9 Required Annual Topics
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {UTAH_TRAINING_TOPICS.map((t) => (
              <div key={t.key} className="flex items-center gap-2 text-sm">
                <div className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" />
                {t.label}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {trainingStaff && (
        <TrainingDialogWrapper
          userId={trainingStaff.userId}
          staffName={trainingStaff.staffName}
          year={year}
          onClose={() => setTrainingStaff(null)}
        />
      )}
      {orientationStaff && (
        <OrientationDialogWrapper
          userId={orientationStaff.userId}
          staffName={orientationStaff.staffName}
          onClose={() => setOrientationStaff(null)}
        />
      )}
    </div>
  );
}

// Wrapper to load training data before opening dialog
function TrainingDialogWrapper({ userId, staffName, year, onClose }: { userId: Id<"users">; staffName: string; year: number; onClose: () => void }) {
  const training = useQuery(api.staffCompliance.listTraining, { userId, year });
  if (!training) return null;
  return <TrainingDialog userId={userId} staffName={staffName} year={year} existingTopics={training as Parameters<typeof TrainingDialog>[0]["existingTopics"]} onClose={onClose} />;
}

function OrientationDialogWrapper({ userId, staffName, onClose }: { userId: Id<"users">; staffName: string; onClose: () => void }) {
  const orientation = useQuery(api.staffCompliance.getOrientation, { userId });
  if (orientation === undefined) return null;
  return <OrientationDialog userId={userId} staffName={staffName} existing={orientation ?? undefined} onClose={onClose} />;
}

// ── Fire Drills Tab ───────────────────────────────────────────────────────────
// Drills are logged per community on Building Safety, alongside hot water and inspections.

function DrillsTab() {
  return (
    <Card>
      <CardContent className="py-8 flex flex-col items-center gap-3 text-center">
        <Flame className="w-8 h-8 text-orange-700" />
        <p className="font-medium">Fire and disaster drills moved to Building Safety</p>
        <p className="text-sm text-muted-foreground max-w-md">Each community now logs drills there by shift, with every resident's ability to evacuate, next to hot water checks and safety inspections.</p>
        <Button size="sm" asChild><Link to="/building-safety">Open Building Safety <ChevronRight className="w-4 h-4" /></Link></Button>
      </CardContent>
    </Card>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────

function ComplianceInner() {
  const [params] = useSearchParams();
  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Compliance Center</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Utah Assisted Living R432-270 — survey readiness, staff credentials, training &amp; drills</p>
        </div>
        <Button size="sm" asChild>
          <Link to="/survey-reports"><FileText className="w-4 h-4 mr-1.5" /> Survey Reports</Link>
        </Button>
      </div>

      <Tabs defaultValue={params.get("tab") ?? "checklist"}>
        {/* Scroll sideways on phones instead of wrapping over the content below */}
        <div className="-mx-1 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
        <TabsList className="w-max gap-1">
          <TabsTrigger value="checklist" className="flex items-center gap-1.5 cursor-pointer">
            <ListChecks className="w-3.5 h-3.5" />Checklist
          </TabsTrigger>
          <TabsTrigger value="overview" className="flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5" />Overview
          </TabsTrigger>
          <TabsTrigger value="calendar" className="flex items-center gap-1.5 cursor-pointer">
            <CalendarDays className="w-3.5 h-3.5" />Calendar
          </TabsTrigger>
          <TabsTrigger value="certifications" className="flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5" />Certifications
          </TabsTrigger>
          <TabsTrigger value="training" className="flex items-center gap-1.5">
            <BookOpen className="w-3.5 h-3.5" />Training
          </TabsTrigger>
          <TabsTrigger value="drills" className="flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5" />Fire &amp; Drills
          </TabsTrigger>
        </TabsList>
        </div>

        <TabsContent value="checklist" className="mt-6"><ChecklistTab /></TabsContent>
        <TabsContent value="overview" className="mt-6"><OverviewTab /></TabsContent>
        <TabsContent value="calendar" className="mt-6"><ComplianceCalendar /></TabsContent>
        <TabsContent value="certifications" className="mt-6"><CertificationsTab /></TabsContent>
        <TabsContent value="training" className="mt-6"><TrainingTab /></TabsContent>
        <TabsContent value="drills" className="mt-6"><DrillsTab /></TabsContent>
      </Tabs>
    </div>
  );
}

export default function CompliancePage() {
  return (
    <div className="p-6 max-w-6xl mx-auto">
      <AuthLoading><Skeleton className="h-48 w-full" /></AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <p className="text-muted-foreground">Sign in to view the Compliance Center.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated><ComplianceInner /></Authenticated>
    </div>
  );
}
