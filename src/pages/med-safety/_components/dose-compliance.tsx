import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { format, parseISO, subDays } from "date-fns";
import { AlertTriangle, ChevronRight, ShieldCheck } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { cn } from "@/lib/utils.ts";
import {
  DOSE_STATE_META, classifyDose, localDay, rateTone, summarizeDoses,
  type ComplianceTotals, type DoseState,
} from "@/lib/med-safety.ts";

const RANGES = [
  { value: "1", label: "Today" },
  { value: "7", label: "Last 7 days" },
  { value: "14", label: "Last 14 days" },
] as const;

const TONE_CLASS = {
  good: "text-green-700 dark:text-green-400",
  warn: "text-amber-700 dark:text-amber-400",
  bad: "text-red-700 dark:text-red-400",
  none: "text-muted-foreground",
} as const;

const TONE_BG = {
  good: "border-l-green-500",
  warn: "border-l-amber-500",
  bad: "border-l-red-500",
  none: "border-l-border",
} as const;

const TW_LABELS: Record<string, string> = { morning: "Morning", noon: "Noon", evening: "Evening", bedtime: "Bedtime" };
// Problem states shown in drill-downs
const ISSUE_STATES: DoseState[] = ["missed", "late", "refused", "held"];

type Dose = {
  date: string; timeWindow: string; leadId: Id<"leads">; residentName: string; unitNumber: string | null;
  locationId: Id<"locations"> | null; medName: string; dose: string; isControlled: boolean;
  status: string | null; administeredAt: string | null; note: string | null;
};
type ClassifiedDose = Dose & { state: DoseState };

function RateCard({ label, totals }: { label: string; totals: ComplianceTotals }) {
  const tone = rateTone(totals.rate);
  return (
    <Card className={cn("py-4 border-l-4", TONE_BG[tone])}>
      <CardContent className="px-4">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className={cn("text-3xl font-bold tabular-nums", TONE_CLASS[tone])}>{totals.rate === null ? "-" : `${totals.rate}%`}</p>
        <p className="text-xs text-muted-foreground mt-1">on time</p>
      </CardContent>
    </Card>
  );
}

function StatCard({ label, value, state }: { label: string; value: number; state: DoseState }) {
  return (
    <Card className="py-4">
      <CardContent className="px-4">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className={cn("text-3xl font-bold tabular-nums", value > 0 && state === "missed" && "text-red-700 dark:text-red-400", value > 0 && state === "late" && "text-amber-700 dark:text-amber-400")}>
          {value}
        </p>
      </CardContent>
    </Card>
  );
}

function ResidentDrillDown({ resident, onClose }: { resident: { name: string; doses: ClassifiedDose[] } | null; onClose: () => void }) {
  const issues = resident?.doses.filter((d) => ISSUE_STATES.includes(d.state)) ?? [];
  return (
    <Dialog open={!!resident} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{resident?.name}</DialogTitle>
          <DialogDescription>Doses that were missed, late, refused or held in this period.</DialogDescription>
        </DialogHeader>
        {issues.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">No issues in this period.</p>
        ) : (
          <div className="divide-y border rounded-lg">
            {issues
              .sort((a, b) => b.date.localeCompare(a.date))
              .map((d) => (
                <div key={`${d.date}|${d.medName}|${d.timeWindow}`} className="p-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">
                      {d.medName} <span className="font-normal text-muted-foreground">{d.dose}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {format(parseISO(d.date), "EEE, MMM d")} · {TW_LABELS[d.timeWindow] ?? d.timeWindow}
                      {d.administeredAt && ` · given ${format(new Date(d.administeredAt), "h:mm a")}`}
                    </p>
                    {d.note && <p className="text-xs text-muted-foreground mt-0.5 italic">{d.note}</p>}
                  </div>
                  <Badge className={DOSE_STATE_META[d.state].className}>{DOSE_STATE_META[d.state].label}</Badge>
                </div>
              ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default function DoseCompliance() {
  const [range, setRange] = useState<string>("1");
  const [locationFilter, setLocationFilter] = useState<string>("all");
  const [drill, setDrill] = useState<{ name: string; doses: ClassifiedDose[] } | null>(null);
  const currentUser = useQuery(api.users.getCurrentUser);
  const locations = useQuery(api.locations.list);
  const isCorporate = currentUser?.role === "corporate";

  // Calendar days are local; compute once per range change
  const { startDate, endDate } = useMemo(() => {
    const today = new Date();
    return { startDate: localDay(subDays(today, Number(range) - 1)), endDate: localDay(today) };
  }, [range]);
  const data = useQuery(api.medSafety.getDoseCompliance, { startDate, endDate });

  const classified = useMemo(() => {
    if (!data) return null;
    const now = new Date();
    return data.doses
      .filter((d) => locationFilter === "all" || d.locationId === locationFilter)
      .map((d) => ({ ...d, state: classifyDose(d, now) }));
  }, [data, locationFilter]);

  const prnStats = useMemo(() => {
    const prn = (data?.prnDoses ?? []).filter((p) => locationFilter === "all" || p.locationId === locationFilter);
    const done = prn.filter((p) => p.effectiveness);
    return {
      total: prn.length,
      followUpRate: prn.length ? Math.round((done.length / prn.length) * 100) : null,
      notEffective: prn.filter((p) => p.effectiveness === "not_effective").length,
    };
  }, [data, locationFilter]);

  const byResident = useMemo(() => {
    if (!classified) return [];
    const map = new Map<string, { leadId: string; name: string; unit: string | null; doses: ClassifiedDose[] }>();
    for (const d of classified) {
      const entry = map.get(d.leadId) ?? { leadId: d.leadId, name: d.residentName, unit: d.unitNumber, doses: [] };
      entry.doses.push(d);
      map.set(d.leadId, entry);
    }
    return [...map.values()]
      .map((r) => ({ ...r, totals: summarizeDoses(r.doses.map((d) => d.state)) }))
      .sort((a, b) => (b.totals.missed + b.totals.late) - (a.totals.missed + a.totals.late) || a.name.localeCompare(b.name));
  }, [classified]);

  const byLocation = useMemo(() => {
    if (!classified || !isCorporate || !locations) return [];
    return locations
      .map((loc) => ({ loc, totals: summarizeDoses(classified.filter((d) => d.locationId === loc._id).map((d) => d.state)) }))
      .filter((l) => l.totals.total > 0);
  }, [classified, isCorporate, locations]);

  const missedNow = classified?.filter((d) => d.state === "missed" && d.date === endDate) ?? [];

  if (!classified) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const totals = summarizeDoses(classified.map((d) => d.state));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <Select value={range} onValueChange={setRange}>
          <SelectTrigger className="w-40 cursor-pointer"><SelectValue /></SelectTrigger>
          <SelectContent>{RANGES.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}</SelectContent>
        </Select>
        {isCorporate && locations && locations.length > 1 && (
          <Select value={locationFilter} onValueChange={setLocationFilter}>
            <SelectTrigger className="w-48 cursor-pointer"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All locations</SelectItem>
              {locations.map((l) => <SelectItem key={l._id} value={l._id}>{l.name}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </div>

      {missedNow.length > 0 && (
        <div className="rounded-xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-4">
          <p className="font-semibold text-red-800 dark:text-red-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" /> {missedNow.length} dose{missedNow.length === 1 ? "" : "s"} missed today
          </p>
          <ul className="mt-2 space-y-1 text-sm text-red-900 dark:text-red-200">
            {missedNow.slice(0, 6).map((d) => (
              <li key={`${d.leadId}|${d.medName}|${d.timeWindow}`} className="truncate">
                {d.residentName}{d.unitNumber ? ` (Unit ${d.unitNumber})` : ""}: {d.medName} {d.dose}, {TW_LABELS[d.timeWindow]}
              </li>
            ))}
            {missedNow.length > 6 && <li className="text-xs">and {missedNow.length - 6} more</li>}
          </ul>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <RateCard label="On-time rate" totals={totals} />
        <StatCard label="Missed" value={totals.missed} state="missed" />
        <StatCard label="Late (over 1 hr)" value={totals.late} state="late" />
        <StatCard label="Refused / held" value={totals.refused + totals.held} state="refused" />
        <Card className="py-4 col-span-2 lg:col-span-1">
          <CardContent className="px-4">
            <p className="text-xs text-muted-foreground">PRN follow-ups done</p>
            <p className="text-3xl font-bold tabular-nums">{prnStats.followUpRate === null ? "-" : `${prnStats.followUpRate}%`}</p>
            <p className="text-xs text-muted-foreground mt-1">
              {prnStats.total} PRN dose{prnStats.total === 1 ? "" : "s"}{prnStats.notEffective ? ` · ${prnStats.notEffective} not effective` : ""}
            </p>
          </CardContent>
        </Card>
      </div>

      {byLocation.length > 1 && locationFilter === "all" && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium text-muted-foreground">By location</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {byLocation.map(({ loc, totals: t }) => (
              <button key={loc._id} type="button" onClick={() => setLocationFilter(loc._id)} className="text-left cursor-pointer">
                <Card className={cn("py-3 border-l-4 hover:bg-accent/40 transition-colors", TONE_BG[rateTone(t.rate)])}>
                  <CardContent className="px-4 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium truncate">{loc.name}</p>
                      <p className="text-xs text-muted-foreground">{t.missed} missed · {t.late} late</p>
                    </div>
                    <p className={cn("text-xl font-bold tabular-nums", TONE_CLASS[rateTone(t.rate)])}>{t.rate === null ? "-" : `${t.rate}%`}</p>
                  </CardContent>
                </Card>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-2">
        <h3 className="text-sm font-medium text-muted-foreground">By resident</h3>
        {byResident.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><ShieldCheck /></EmptyMedia>
              <EmptyTitle>No scheduled doses</EmptyTitle>
              <EmptyDescription>There are no scheduled medications for this period.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="border rounded-xl bg-card divide-y overflow-hidden">
            {byResident.map((r) => {
              const tone = rateTone(r.totals.rate);
              return (
                <button
                  key={r.leadId}
                  type="button"
                  onClick={() => setDrill({ name: r.name, doses: r.doses })}
                  className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-accent/40 transition-colors cursor-pointer"
                >
                  <span className={cn("w-2 h-8 rounded-full shrink-0", {
                    "bg-green-500": tone === "good", "bg-amber-500": tone === "warn", "bg-red-500": tone === "bad", "bg-muted": tone === "none",
                  })} />
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm truncate">{r.name}</p>
                    <p className="text-xs text-muted-foreground">{r.unit ? `Unit ${r.unit} · ` : ""}{r.totals.total} doses</p>
                  </div>
                  <div className="hidden sm:flex gap-1.5">
                    {r.totals.missed > 0 && <Badge className={DOSE_STATE_META.missed.className}>{r.totals.missed} missed</Badge>}
                    {r.totals.late > 0 && <Badge className={DOSE_STATE_META.late.className}>{r.totals.late} late</Badge>}
                    {r.totals.refused > 0 && <Badge className={DOSE_STATE_META.refused.className}>{r.totals.refused} refused</Badge>}
                  </div>
                  <span className={cn("text-sm font-semibold tabular-nums w-12 text-right", TONE_CLASS[tone])}>
                    {r.totals.rate === null ? "-" : `${r.totals.rate}%`}
                  </span>
                  <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                </button>
              );
            })}
          </div>
        )}
      </div>

      <ResidentDrillDown resident={drill} onClose={() => setDrill(null)} />
    </div>
  );
}
