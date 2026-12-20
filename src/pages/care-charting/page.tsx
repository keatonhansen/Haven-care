import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import StaffAuthGate from "@/components/offline/staff-auth-gate.tsx";
import SavedCopyNote from "@/components/offline/saved-copy-note.tsx";
import { useOfflineSnapshot } from "@/hooks/use-offline-snapshot.ts";
import { addDays, format, parseISO } from "date-fns";
import { ChevronLeft, ChevronRight, HandHeart, Lock, Search } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { SHIFTS, shiftAt, type Shift } from "@/convex/careChartingLogic.ts";
import { usePermissions } from "@/hooks/use-permissions.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Progress } from "@/components/ui/progress.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import ResidentCareCard from "./_components/resident-care-card.tsx";
import MissedCarePanel from "./_components/missed-care-panel.tsx";
import { SHIFT_LABELS, SHIFT_TIMES } from "@/lib/care-labels.ts";

type Filter = "open" | "all";

function CareChartingInner() {
  // Start on whatever shift is on the clock right now
  const [now] = useState(() => shiftAt(new Date()));
  const [date, setDate] = useState(now.date);
  const [shift, setShift] = useState<Shift>(now.shift);
  const [filter, setFilter] = useState<Filter>("open");
  const [search, setSearch] = useState("");
  const [tzOffsetMinutes] = useState(() => new Date().getTimezoneOffset());

  const { can, loaded } = usePermissions();
  const canChart = can("care_charting", "edit");
  const canManageCare = can("care_charting", "manage");
  const liveResidents = useQuery(api.careCharting.shiftBoard, canChart ? { date, shift, tzOffsetMinutes } : "skip");
  const { data: residents, savedAt } = useOfflineSnapshot(`careChart:${date}:${shift}`, liveResidents);

  const stats = useMemo(() => {
    // Residents out of the building with nothing charted don't count against the shift
    const all = (residents ?? []).filter((r) => !r.away || r.tasks.some((t) => t.chart)).flatMap((r) => r.tasks);
    const charted = all.filter((t) => t.chart).length;
    return { total: all.length, charted, percent: all.length ? Math.round((charted / all.length) * 100) : 0 };
  }, [residents]);

  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (residents ?? [])
      .filter((r) => filter === "all" || (!r.away && (r.tasks.some((t) => !t.chart) || r.totalTasks === 0)))
      .filter((r) => !term || r.residentName.toLowerCase().includes(term) || (r.unitNumber ?? "").toLowerCase().includes(term));
  }, [residents, filter, search]);

  if (!loaded) return <Skeleton className="h-40 w-full" />;
  if (!canChart) {
    return (
      <div className="py-16 text-center max-w-md mx-auto">
        <Lock className="w-10 h-10 mx-auto text-muted-foreground/50 mb-3" />
        <h2 className="font-semibold">Care charting is for caregivers</h2>
        <p className="text-sm text-muted-foreground mt-1">CNAs, med techs, nurses and administrators can chart personal care.</p>
      </div>
    );
  }

  const isCurrentShift = date === now.date && shift === now.shift;
  const awayCount = (residents ?? []).filter((r) => r.away).length;
  const shiftDay = (n: number) => setDate(format(addDays(parseISO(date), n), "yyyy-MM-dd"));

  return (
    <div className="space-y-5">
      {canManageCare && <MissedCarePanel today={now.date} tzOffsetMinutes={tzOffsetMinutes} />}

      <div className="flex items-center gap-2 flex-wrap">
        <div className="flex items-center gap-1">
          <Button variant="secondary" size="icon" className="h-11 w-11 cursor-pointer" onClick={() => shiftDay(-1)} aria-label="Previous day">
            <ChevronLeft className="w-5 h-5" />
          </Button>
          <div className="px-3 min-w-36 text-center">
            <p className="font-semibold leading-tight">{date === now.date ? "Today" : format(parseISO(date), "EEEE")}</p>
            <p className="text-xs text-muted-foreground">{format(parseISO(date), "MMMM d, yyyy")}</p>
          </div>
          <Button variant="secondary" size="icon" className="h-11 w-11 cursor-pointer" onClick={() => shiftDay(1)} aria-label="Next day">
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
        {!isCurrentShift && (
          <Button variant="ghost" className="cursor-pointer" onClick={() => { setDate(now.date); setShift(now.shift); }}>
            Current shift
          </Button>
        )}
      </div>

      <SavedCopyNote savedAt={savedAt} />
      <Card className="py-4">
        <CardContent className="px-4 space-y-3">
          <div className="flex items-end justify-between gap-2">
            <div>
              <p className="text-sm text-muted-foreground">{SHIFT_LABELS[shift]} shift charted</p>
              <p className="text-3xl font-bold leading-tight">{residents === undefined ? "–" : `${stats.percent}%`}</p>
            </div>
            <p className="text-sm text-muted-foreground">{stats.charted} of {stats.total} tasks</p>
          </div>
          <Progress value={stats.percent} className="h-2.5" />
          {awayCount > 0 && (
            <p className="text-xs text-muted-foreground">{awayCount} resident{awayCount === 1 ? " is" : "s are"} out of the building and not counted. See them under All residents.</p>
          )}
        </CardContent>
      </Card>

      <div className="flex items-center gap-2 flex-wrap">
        <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
          <TabsList className="h-11">
            <TabsTrigger value="open" className="px-4 cursor-pointer">Still to chart</TabsTrigger>
            <TabsTrigger value="all" className="px-4 cursor-pointer">All residents</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="relative w-full sm:w-60 sm:ml-auto">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Apartment or name" className="h-11 pl-9" />
        </div>
      </div>

      {residents === undefined ? (
        <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-36 w-full" />)}</div>
      ) : shown.length === 0 ? (
        <Empty className="border rounded-xl">
          <EmptyHeader>
            <EmptyMedia variant="icon"><HandHeart /></EmptyMedia>
            <EmptyTitle>
              {search ? "No matching residents" : residents.length === 0 ? "No current residents" : "Shift fully charted"}
            </EmptyTitle>
            <EmptyDescription>
              {search ? "Try a different apartment number or name." : residents.length === 0 ? "Residents appear here once they've moved in." : "Every care task on this shift has been charted."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-3">
          {shown.map((r) => <ResidentCareCard key={r.leadId} resident={r} date={date} shift={shift} canEdit={canManageCare} />)}
        </div>
      )}
    </div>
  );
}

export default function CareChartingPage() {
  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-5">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <HandHeart className="w-6 h-6 text-primary" />
          Care Charting
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Each resident's personal care for the shift. Tap Done as you go, or Other to chart a refusal.
        </p>
      </div>
      <StaffAuthGate
        loading={<Skeleton className="h-40 w-full" />}
        signedOut={<div className="py-12 text-center"><SignInButton /></div>}
      >
        <CareChartingInner />
      </StaffAuthGate>
    </div>
  );
}
