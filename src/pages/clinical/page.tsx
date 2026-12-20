import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Authenticated } from "convex/react";
import { Link } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription } from "@/components/ui/empty.tsx";
import { ErrorState, ErrorStateHeader, ErrorStateMedia, ErrorStateTitle, ErrorStateDescription } from "@/components/ui/error-state.tsx";
import {
  Stethoscope,
  HeartPulse,
  ClipboardList,
  AlertTriangle,
  CalendarClock,
  ChevronRight,
  ShieldCheck,
  Activity,
  Scale,
  CalendarCheck,
} from "lucide-react";
import { cn } from "@/lib/utils.ts";
import { plural } from "@/lib/plural.ts";

function StatCard({
  icon: Icon,
  label,
  value,
  tone,
}: {
  icon: React.ElementType;
  label: string;
  value: number;
  tone: "default" | "danger" | "warning";
}) {
  const toneClasses = {
    default: "bg-primary/10 text-primary",
    danger: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
    warning: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400",
  } as const;
  return (
    <Card>
      <CardContent className="pt-4 pb-4">
        <div className="flex items-center gap-3">
          <div className={cn("w-9 h-9 rounded-lg flex items-center justify-center shrink-0", toneClasses[tone])}>
            <Icon className="w-4 h-4" />
          </div>
          <div>
            <p className="text-2xl font-bold tabular-nums">{value}</p>
            <p className="text-xs text-muted-foreground">{label}</p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function ResidentRow({
  resident,
}: {
  resident: {
    leadId: string;
    residentName: string;
    unitNumber: string | null;
    careLevel: string | null;
    overdueAssessments: number;
    carePlansDueForReview: number;
    activeCarePlans: number;
    hasOutOfRangeVitals: boolean;
    lastVitalsRecordedAt: string | null;
    daysSinceLastVitals: number | null;
    recentFalls: number;
    weightFlags: string[];
    weighDue: boolean;
    reviews: { label: string; dueDate: string; status: "overdue" | "due_soon" }[];
  };
}) {
  return (
    <Link
      to={`/leads/${resident.leadId}`}
      className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border bg-card hover:bg-accent/50 transition-colors cursor-pointer"
    >
      <div className="flex items-center gap-3 min-w-0">
        <div
          className={cn(
            "w-9 h-9 rounded-full flex items-center justify-center text-sm font-semibold shrink-0",
            resident.hasOutOfRangeVitals
              ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
              : "bg-primary/10 text-primary",
          )}
        >
          {resident.residentName.split(" ").map((n) => n[0]).join("").slice(0, 2)}
        </div>
        <div className="min-w-0">
          <p className="font-medium text-sm truncate">{resident.residentName}</p>
          <p className="text-xs text-muted-foreground truncate">
            {[resident.unitNumber ? `Unit ${resident.unitNumber}` : null, resident.careLevel]
              .filter(Boolean)
              .join(" · ") || "No unit assigned"}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-1.5 flex-wrap justify-end shrink-0">
        {resident.hasOutOfRangeVitals && (
          <Badge className="text-xs bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400">
            Vitals out of range
          </Badge>
        )}
        {resident.weightFlags.length > 0 && (
          <Badge className="text-xs bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400" title={resident.weightFlags.join(" · ")}>
            Weight loss
          </Badge>
        )}
        {resident.reviews.map((rv) => (
          <Badge
            key={rv.label}
            className={cn(
              "text-xs",
              rv.status === "overdue"
                ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
                : "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400",
            )}
          >
            {rv.label} {rv.status === "overdue" ? "overdue" : "due soon"}
          </Badge>
        ))}
        {resident.weighDue && <Badge variant="secondary" className="text-xs">Weight due</Badge>}
        {resident.recentFalls > 0 && (
          <Badge className="text-xs bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400">
            {resident.recentFalls} fall{resident.recentFalls !== 1 ? "s" : ""} in 90 days
          </Badge>
        )}
        {resident.overdueAssessments > 0 && (
          <Badge className="text-xs bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
            {resident.overdueAssessments} assessment{resident.overdueAssessments !== 1 ? "s" : ""} overdue
          </Badge>
        )}
        {resident.carePlansDueForReview > 0 && (
          <Badge className="text-xs bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400">
            {resident.carePlansDueForReview} care plan{resident.carePlansDueForReview !== 1 ? "s" : ""} due
          </Badge>
        )}
        {resident.daysSinceLastVitals === null ? (
          <Badge variant="secondary" className="text-xs">No vitals on file</Badge>
        ) : resident.daysSinceLastVitals > 7 ? (
          <Badge variant="secondary" className="text-xs">
            {resident.daysSinceLastVitals}d since vitals
          </Badge>
        ) : null}
        <ChevronRight className="w-4 h-4 text-muted-foreground ml-1" />
      </div>
    </Link>
  );
}

function ClinicalDashboardInner() {
  const data = useQuery(api.clinical.getFacilityOverview);

  if (data === undefined) {
    return (
      <div className="p-6 max-w-5xl mx-auto space-y-6">
        <Skeleton className="h-8 w-64" />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}
        </div>
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}
        </div>
      </div>
    );
  }

  if (data === null) {
    return (
      <div className="p-6 max-w-5xl mx-auto">
        <ErrorState>
          <ErrorStateHeader>
            <ErrorStateMedia variant="icon"><ShieldCheck /></ErrorStateMedia>
            <ErrorStateTitle>Clinical access required</ErrorStateTitle>
            <ErrorStateDescription>
              This dashboard is only available to nursing and clinical staff.
            </ErrorStateDescription>
          </ErrorStateHeader>
        </ErrorState>
      </div>
    );
  }

  const { residents, summary } = data;

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <div>
        <div className="flex items-center gap-2 mb-1">
          <Stethoscope className="w-5 h-5 text-primary" />
          <h1 className="text-2xl font-semibold">Clinical Dashboard</h1>
        </div>
        <p className="text-muted-foreground text-sm">
          Facility-wide view of weights, reviews, assessments, care plans, and vitals needing attention
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
        <StatCard icon={Scale} label="Significant weight loss" value={summary.residentsWithWeightLoss} tone={summary.residentsWithWeightLoss > 0 ? "danger" : "default"} />
        <StatCard icon={CalendarCheck} label="Reassessments / service plans overdue" value={summary.reviewsOverdue} tone={summary.reviewsOverdue > 0 ? "danger" : "default"} />
        <StatCard icon={Activity} label="Repeat fallers (90 days)" value={summary.repeatFallers} tone={summary.repeatFallers > 0 ? "danger" : "default"} />
        <StatCard icon={ClipboardList} label="Assessments overdue" value={summary.overdueAssessments} tone={summary.overdueAssessments > 0 ? "warning" : "default"} />
        <StatCard icon={CalendarClock} label="Care plans due for review" value={summary.carePlansDueForReview} tone={summary.carePlansDueForReview > 0 ? "warning" : "default"} />
        <StatCard icon={AlertTriangle} label="Out-of-range vitals" value={summary.residentsWithOutOfRangeVitals} tone={summary.residentsWithOutOfRangeVitals > 0 ? "danger" : "default"} />
        <StatCard icon={HeartPulse} label="Missing recent vitals" value={summary.residentsMissingRecentVitals} tone={summary.residentsMissingRecentVitals > 0 ? "warning" : "default"} />
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-muted-foreground">Residents needing attention</h2>
          <span className="text-xs text-muted-foreground">{residents.length} of {plural(summary.totalResidents, "resident")}</span>
        </div>

        {residents.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><ShieldCheck /></EmptyMedia>
              <EmptyTitle>All clear</EmptyTitle>
              <EmptyDescription>
                No residents currently have weight loss, repeat falls, overdue reviews, assessments, or vitals concerns.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="space-y-2">
            {residents.map((r) => <ResidentRow key={r.leadId} resident={r} />)}
          </div>
        )}
      </div>
    </div>
  );
}

export default function ClinicalDashboardPage() {
  return (
    <Authenticated>
      <ClinicalDashboardInner />
    </Authenticated>
  );
}
