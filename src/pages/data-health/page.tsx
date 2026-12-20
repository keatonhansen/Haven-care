import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, Authenticated, AuthLoading, Unauthenticated } from "convex/react";
import { format } from "date-fns";
import { toast } from "sonner";
import {
  ShieldCheck, Pill, ClipboardList, FileWarning, UserX, MapPinOff, ArrowRight, CheckCircle2, AlertTriangle, BedDouble, Unlink,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { HealthIssue, HealthIssueKind } from "@/convex/dataHealth.ts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription } from "@/components/ui/empty.tsx";
import RoomFixActions from "./_components/room-fix-actions.tsx";
import TestResidentsCard from "./_components/test-residents-card.tsx";
import { errorMessage } from "./_lib/errors.ts";

type Group = { key: string; label: string; icon: LucideIcon; kinds: HealthIssueKind[] };

const GROUPS: Group[] = [
  { key: "meds", label: "Medications", icon: Pill, kinds: ["med_past_end", "med_moved_out"] },
  { key: "care", label: "Care plans & assessments", icon: ClipboardList, kinds: ["no_care_plan", "no_assessment"] },
  { key: "certs", label: "Expired staff documents", icon: FileWarning, kinds: ["cert_expired"] },
  { key: "staff", label: "Staff setup", icon: UserX, kinds: ["staff_no_role", "staff_no_location"] },
  { key: "rooms", label: "Apartment links", icon: BedDouble, kinds: ["room_no_resident", "resident_no_room"] },
];

const KIND_ICONS: Record<HealthIssueKind, LucideIcon> = {
  med_past_end: Pill,
  med_moved_out: Pill,
  no_care_plan: ClipboardList,
  no_assessment: ClipboardList,
  cert_expired: FileWarning,
  staff_no_role: UserX,
  staff_no_location: MapPinOff,
  room_no_resident: BedDouble,
  resident_no_room: Unlink,
};

// Where the "Open" button takes the user for each kind of issue
function issueLink(issue: HealthIssue): { to: string; label: string } {
  switch (issue.kind) {
    case "med_past_end":
    case "med_moved_out":
      return { to: `/leads/${issue.leadId}?tab=medications`, label: "Open medications" };
    case "no_care_plan":
      return { to: `/leads/${issue.leadId}?tab=care_plans`, label: "Open resident" };
    case "no_assessment":
      return { to: `/leads/${issue.leadId}?tab=assessments`, label: "Open assessments" };
    case "cert_expired":
      return { to: "/compliance", label: "Open compliance" };
    case "staff_no_role":
    case "staff_no_location":
      return { to: "/staff", label: "Open staff directory" };
    case "room_no_resident":
      return { to: "/census", label: "Open board" };
    case "resident_no_room":
      return { to: `/leads/${issue.leadId}`, label: "Open resident" };
  }
}

function IssueRow({ issue }: { issue: HealthIssue }) {
  const discontinue = useMutation(api.dataHealth.discontinueMedications);
  const [fixing, setFixing] = useState(false);
  const Icon = KIND_ICONS[issue.kind];
  const link = issueLink(issue);

  const handleFix = async (medicationId: Id<"medications">) => {
    setFixing(true);
    try {
      await discontinue({ ids: [medicationId] });
      toast.success("Medication discontinued");
    } catch (err) {
      toast.error(errorMessage(err, "Couldn't discontinue the medication"));
    } finally {
      setFixing(false);
    }
  };

  return (
    <div className="flex items-start gap-3 py-3 flex-wrap sm:flex-nowrap">
      <div
        className={
          issue.severity === "high"
            ? "w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-400"
            : "w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400"
        }
      >
        <Icon className="w-4 h-4" />
      </div>
      <div className="flex-1 min-w-0 basis-48">
        <p className="text-sm font-medium break-words">{issue.title}</p>
        <p className="text-xs text-muted-foreground mt-0.5 break-words">{issue.detail}</p>
      </div>
      <div className="flex items-center gap-2 w-full sm:w-auto justify-end shrink-0 flex-wrap">
        {(issue.kind === "room_no_resident" || issue.kind === "resident_no_room") && <RoomFixActions issue={issue} />}
        {issue.medicationId && (
          <Button size="sm" onClick={() => handleFix(issue.medicationId!)} disabled={fixing} className="cursor-pointer h-9">
            {fixing ? <Spinner /> : <CheckCircle2 className="w-4 h-4 mr-1.5" />}
            Discontinue
          </Button>
        )}
        <Button size="sm" variant="secondary" asChild className="cursor-pointer h-9">
          <Link to={link.to}>
            {link.label} <ArrowRight className="w-3.5 h-3.5 ml-1.5" />
          </Link>
        </Button>
      </div>
    </div>
  );
}

function GroupCard({ group, issues }: { group: Group; issues: HealthIssue[] }) {
  const discontinue = useMutation(api.dataHealth.discontinueMedications);
  const [fixingAll, setFixingAll] = useState(false);
  const medIds = issues.flatMap((i) => (i.medicationId ? [i.medicationId] : []));

  const handleFixAll = async () => {
    setFixingAll(true);
    try {
      const n = await discontinue({ ids: medIds });
      toast.success(`${n} medication${n === 1 ? "" : "s"} discontinued`);
    } catch (err) {
      toast.error(errorMessage(err, "Couldn't discontinue the medications"));
    } finally {
      setFixingAll(false);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-0 flex flex-row items-center justify-between gap-3 flex-wrap">
        <CardTitle className="text-base flex items-center gap-2">
          <group.icon className="w-4 h-4 text-muted-foreground" />
          {group.label}
          <Badge variant="secondary">{issues.length}</Badge>
        </CardTitle>
        {medIds.length > 1 && (
          <Button size="sm" variant="ghost" onClick={handleFixAll} disabled={fixingAll} className="cursor-pointer">
            {fixingAll && <Spinner />} Discontinue all {medIds.length}
          </Button>
        )}
      </CardHeader>
      <CardContent className="divide-y">
        {issues.map((issue) => (
          <IssueRow key={issue.id} issue={issue} />
        ))}
      </CardContent>
    </Card>
  );
}

function DataHealthInner() {
  const today = format(new Date(), "yyyy-MM-dd");
  const issues = useQuery(api.dataHealth.listIssues, { today });

  const grouped = useMemo(
    () => GROUPS.map((g) => ({ group: g, items: (issues ?? []).filter((i) => g.kinds.includes(i.kind)) })),
    [issues],
  );

  if (issues === undefined) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-20" />)}
        </div>
        {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-40 w-full" />)}
      </div>
    );
  }

  if (issues === null) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon"><ShieldCheck /></EmptyMedia>
          <EmptyTitle>Admins and nursing only</EmptyTitle>
          <EmptyDescription>Ask an administrator if you need access to the data health check.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const highCount = issues.filter((i) => i.severity === "high").length;

  return (
    <div className="space-y-5">
      {/* Summary tiles double as a quick read of where the problems are */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {grouped.map(({ group, items }) => (
          <Card key={group.key} className="py-4">
            <CardContent className="px-4 flex items-center gap-3">
              <group.icon className={items.length > 0 ? "w-5 h-5 text-red-700" : "w-5 h-5 text-emerald-700"} />
              <div className="min-w-0">
                <p className="text-2xl font-bold leading-none">{items.length}</p>
                <p className="text-xs text-muted-foreground mt-1 truncate">{group.label}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <TestResidentsCard />

      {issues.length === 0 ? (
        <Empty className="border rounded-xl">
          <EmptyHeader>
            <EmptyMedia variant="icon"><CheckCircle2 /></EmptyMedia>
            <EmptyTitle>Records look survey-ready</EmptyTitle>
            <EmptyDescription>No medication, care plan, assessment, staff, or apartment record problems found.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          {highCount > 0 && (
            <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {highCount} high-priority issue{highCount === 1 ? "" : "s"} a surveyor would likely flag
            </div>
          )}
          {grouped
            .filter(({ items }) => items.length > 0)
            .map(({ group, items }) => (
              <GroupCard key={group.key} group={group} issues={items} />
            ))}
        </>
      )}
    </div>
  );
}

export default function DataHealthPage() {
  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-5">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <ShieldCheck className="w-6 h-6 text-primary" />
          Data Health Check
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Records likely to look wrong on a survey. Fix them here or jump to the record.
        </p>
      </div>
      <AuthLoading>
        <Skeleton className="h-40 w-full" />
      </AuthLoading>
      <Unauthenticated>
        <div className="py-12 text-center"><SignInButton /></div>
      </Unauthenticated>
      <Authenticated>
        <DataHealthInner />
      </Authenticated>
    </div>
  );
}
