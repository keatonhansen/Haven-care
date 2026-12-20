import { useMemo, useState } from "react";
import { useQuery, Authenticated, AuthLoading, Unauthenticated } from "convex/react";
import { addDays, format, parseISO } from "date-fns";
import {
  AlertTriangle, CalendarClock, ChevronLeft, ChevronRight, ClipboardList, Download, HandHeart,
  HeartPulse, Lock, Pill, PillBottle, Scale, Wrench, type LucideIcon,
} from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { SHIFTS, type Shift } from "@/convex/careChartingLogic.ts";
import { defaultHandoffShift } from "@/convex/handoffLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { StatusBadge, StatusBanner } from "@/components/status-badge.tsx";
import { exportSectionsPDF } from "@/lib/survey-export.ts";
import { SHIFT_LABELS, SHIFT_TIMES } from "@/lib/care-labels.ts";
import SectionCard from "./_components/section-card.tsx";
import { NotesCard, SignOffCard } from "./_components/handoff-cards.tsx";
import { ChangesSection, OverdueSection } from "./_components/change-sections.tsx";
import StableResidents from "./_components/stable-residents.tsx";
import JumpToSignOff from "./_components/jump-to-sign-off.tsx";
import { SHOWN_IN_CHANGES, buildSections, buildTopPdfSections, type SectionKey } from "./_lib/sections.ts";
import { runPdf } from "@/lib/pdf.ts";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { usePermissions } from "@/hooks/use-permissions.ts";

const SECTION_ICONS: Record<SectionKey, LucideIcon> = {
  incidents: AlertTriangle,
  vitals: HeartPulse,
  clinicalWatch: Scale,
  prnDoses: PillBottle,
  refusedMeds: Pill,
  missedCare: HandHeart,
  workOrders: Wrench,
  appointments: CalendarClock,
};

function HandoffInner() {
  const [initial] = useState(() => defaultHandoffShift(new Date()));
  const [date, setDate] = useState(initial.date);
  const [shift, setShift] = useState<Shift>(initial.shift);
  const [tzOffsetMinutes] = useState(() => new Date().getTimezoneOffset());
  const { homeId: pickedLocation, choose: setPickedLocation } = useHomeCommunity();

  const currentUser = useQuery(api.users.getCurrentUser);
  const locations = useQuery(api.locations.list);
  const perms = usePermissions();
  const allowed = perms.can("shift_handoff", "edit");
  const isCorporate = currentUser?.role === "corporate";
  const locationId = (isCorporate ? pickedLocation ?? currentUser?.locationId ?? locations?.[0]?._id : currentUser?.locationId) ?? undefined;

  const report = useQuery(
    api.handoff.report,
    allowed && locationId ? { date, shift, tzOffsetMinutes, locationId } : "skip",
  );
  const sections = useMemo(() => (report ? buildSections(report) : []), [report]);
  const residentsById = useMemo(() => new Map((report?.residents ?? []).map((r) => [r.leadId, r])), [report]);
  const changeCount = report ? report.changes.reduce((n, g) => n + g.items.length, 0) : 0;

  if (currentUser === undefined || !perms.loaded) return <Skeleton className="h-40 w-full" />;
  if (!allowed) {
    return (
      <div className="py-16 text-center max-w-md mx-auto">
        <Lock className="w-10 h-10 mx-auto text-muted-foreground/50 mb-3" />
        <h2 className="font-semibold">Shift handoff is for care staff</h2>
        <p className="text-sm text-muted-foreground mt-1">Nurses, CNAs, med techs and administrators share the handoff report.</p>
      </div>
    );
  }
  if (!locationId) {
    return <p className="py-12 text-center text-sm text-muted-foreground">Your account isn't assigned to a community yet. Ask an administrator to set it in Staff Directory.</p>;
  }

  const locationName = locations?.find((l) => l._id === locationId)?.name ?? "";
  const target = { date, shift, locationId };
  const shiftTitle = `${SHIFT_LABELS[shift]} shift · ${format(parseISO(date), "EEEE, MMMM d")}`;
  const moveDay = (n: number) => setDate(format(addDays(parseISO(date), n), "yyyy-MM-dd"));
  const isDefault = date === initial.date && shift === initial.shift;

  const handlePdf = () => {
    if (!report) return;
    const notes = {
      title: "Notes from the outgoing shift", summary: [], head: ["Notes", "By"],
      body: report.notes.text ? [[report.notes.text, report.notes.by ?? ""]] : [], emptyText: "No notes",
    };
    const acks = {
      title: "Sign-off", summary: [], head: ["Signed by", "Time"],
      body: report.acks.map((a) => [a.name, format(new Date(a.acknowledgedAt), "MMM d, yyyy h:mm a")]), emptyText: "Not signed yet",
    };
    runPdf(() => exportSectionsPDF(
      `Shift Handoff · ${locationName}`,
      `${shiftTitle} (${SHIFT_TIMES[shift]})`,
      [...buildTopPdfSections(report), notes, ...sections.map((s) => s.pdf), acks],
      currentUser?.name ?? "Staff",
      { kicker: "Shift handoff report", continuous: true },
    ));
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 flex-wrap">
        <div className="flex items-center gap-1">
          <Button variant="secondary" size="icon" className="h-11 w-11 cursor-pointer" onClick={() => moveDay(-1)} aria-label="Previous day">
            <ChevronLeft className="w-5 h-5" />
          </Button>
          <div className="px-3 min-w-36 text-center">
            <p className="font-semibold leading-tight">{format(parseISO(date), "EEEE")}</p>
            <p className="text-xs text-muted-foreground">{format(parseISO(date), "MMMM d, yyyy")}</p>
          </div>
          <Button variant="secondary" size="icon" className="h-11 w-11 cursor-pointer" onClick={() => moveDay(1)} aria-label="Next day">
            <ChevronRight className="w-5 h-5" />
          </Button>
        </div>
        <Tabs value={shift} onValueChange={(v) => setShift(v as Shift)}>
          <TabsList className="h-11">
            {SHIFTS.map((s) => (
              <TabsTrigger key={s} value={s} className="px-3 sm:px-4 cursor-pointer flex-col gap-0 leading-tight">
                <span>{SHIFT_LABELS[s]}</span>
                <span className="text-[10px] text-muted-foreground font-normal hidden sm:block">{SHIFT_TIMES[s]}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {!isDefault && (
          <Button variant="ghost" className="cursor-pointer" onClick={() => { setDate(initial.date); setShift(initial.shift); }}>
            Latest handoff
          </Button>
        )}
        <div className="flex items-center gap-2 w-full sm:w-auto sm:ml-auto">
          {isCorporate && locations && locations.length > 0 && (
            <Select value={locationId} onValueChange={(v) => setPickedLocation(v as Id<"locations">)}>
              <SelectTrigger className="h-11 flex-1 sm:w-44 cursor-pointer" aria-label="Community"><SelectValue /></SelectTrigger>
              <SelectContent>
                {locations.map((l) => <SelectItem key={l._id} value={l._id}>{l.name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          <Button variant="secondary" onClick={handlePdf} disabled={!report} className="h-11 cursor-pointer">
            <Download className="w-4 h-4 mr-1.5" />PDF
          </Button>
        </div>
      </div>

      {report === undefined ? (
        <div className="grid gap-4 md:grid-cols-2">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-36 w-full" />)}</div>
      ) : report === null ? (
        <p className="py-12 text-center text-sm text-muted-foreground">This report isn't available for your account.</p>
      ) : (
        <>
          <JumpToSignOff signed={report.acknowledgedByMe} count={report.acks.length} />
          <div className="rounded-xl border bg-card px-4 py-3 flex items-center gap-3 flex-wrap">
            <ClipboardList className="w-5 h-5 text-primary shrink-0" />
            <div className="flex-1 min-w-48">
              <p className="font-semibold">{shiftTitle}</p>
              <p className="text-xs text-muted-foreground">
                {locationName} · {format(new Date(report.shiftStart), "h:mm a")} to {format(new Date(report.shiftEnd), "h:mm a")}
              </p>
            </div>
            {report.inProgress && <StatusBadge tone="info">Shift in progress</StatusBadge>}
            {changeCount > 0 ? (
              <StatusBadge tone="warning">{changeCount} change{changeCount === 1 ? "" : "s"}</StatusBadge>
            ) : (
              <StatusBadge tone="success">No changes</StatusBadge>
            )}
            {report.overdueReviews.length > 0 && <StatusBadge tone="warning">{report.overdueReviews.length} overdue</StatusBadge>}
          </div>
          {report.truncated && (
            <StatusBanner tone="warning">Some items may be missing because this shift has an unusually large amount of data.</StatusBanner>
          )}

          <ChangesSection report={report} residents={residentsById} target={target} />
          <OverdueSection report={report} />
          <NotesCard report={report} target={target} tzOffsetMinutes={tzOffsetMinutes} />

          <section aria-labelledby="details-title" className="space-y-2">
            <h2 id="details-title" className="text-lg font-semibold">Also this shift</h2>
            <div className="grid gap-4 md:grid-cols-2">
              {sections.filter((s) => !SHOWN_IN_CHANGES.has(s.key)).map((s) => <SectionCard key={s.key} section={s} icon={SECTION_ICONS[s.key]} />)}
            </div>
          </section>

          <StableResidents residents={report.residents} target={target} />
          <SignOffCard report={report} target={target} />
        </>
      )}
    </div>
  );
}

export default function ShiftHandoffPage() {
  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <ClipboardList className="w-6 h-6 text-primary" />
          Shift Handoff
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          What happened on the shift, built automatically. Add notes before you leave; sign when you take over.
        </p>
      </div>
      <AuthLoading><Skeleton className="h-40 w-full" /></AuthLoading>
      <Unauthenticated><div className="py-12 text-center"><SignInButton /></div></Unauthenticated>
      <Authenticated><HandoffInner /></Authenticated>
    </div>
  );
}
