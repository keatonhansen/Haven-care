import { useMemo, useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { motion } from "motion/react";
import { Search, ShieldAlert, Syringe, Users } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { TRACKED, TRACKED_LABELS, type Tracked } from "@/convex/residentVaccineLogic.ts";
import { Input } from "@/components/ui/input.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import CommunityPicker from "@/components/community-picker.tsx";
import VaccineStatusPill from "@/components/vaccines/vaccine-status-pill.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { localToday } from "@/lib/day.ts";
import { cn } from "@/lib/utils.ts";

type Filter = "all" | Tracked;

function TrackerInner() {
  const { homeId, choose } = useHomeCommunity();
  const today = localToday();
  const data = useQuery(api.residentVaccines.tracker, { locationId: homeId, today });
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");

  const counts = useMemo(() => {
    const c = Object.fromEntries(TRACKED.map((g) => [g, 0])) as Record<Tracked, number>;
    for (const r of data?.residents ?? []) for (const g of TRACKED) if (r.statuses[g].status === "due" || r.statuses[g].status === "positive") c[g]++;
    return c;
  }, [data]);

  if (data === undefined) return <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16 w-full rounded-xl" />)}</div>;
  if (data === null) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon"><ShieldAlert /></EmptyMedia>
          <EmptyTitle>Vaccine records are limited</EmptyTitle>
          <EmptyDescription>Administrators, nursing, clinical staff and med techs can view immunizations.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const needs = (r: (typeof data.residents)[number]) => (g: Tracked) => r.statuses[g].status === "due" || r.statuses[g].status === "positive";
  const q = search.trim().toLowerCase();
  const shown = data.residents.filter((r) =>
    (!q || r.name.toLowerCase().includes(q) || (r.unit ?? "").toLowerCase().includes(q)) &&
    (filter === "all" || needs(r)(filter)));
  const total = data.residents.length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1">
          <h1 className="flex items-center gap-2 text-2xl font-bold"><Syringe className="size-6 text-primary" />Vaccine Tracker</h1>
          <p className="mt-1 max-w-2xl text-pretty text-sm text-muted-foreground">
            Flu for this season, COVID-19 within a year, pneumonia and TB screening on file, for every current resident. Scan vaccine cards into the Scan Inbox to fill gaps.
          </p>
        </div>
        <CommunityPicker value={data.locationId} onChange={choose} />
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {TRACKED.map((g, i) => {
          const pct = total ? Math.round(((total - counts[g]) / total) * 100) : 0;
          const active = filter === g;
          return (
            <motion.button
              key={g}
              type="button"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05, ease: "easeOut" }}
              onClick={() => setFilter(active ? "all" : g)}
              className={cn("cursor-pointer rounded-xl border bg-card p-3 text-left transition-colors hover:bg-muted/50", active && "border-primary ring-1 ring-primary")}
            >
              <p className="text-xs font-medium text-muted-foreground">{TRACKED_LABELS[g]}</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{pct}%</p>
              <p className="text-xs text-muted-foreground">{counts[g] === 0 ? "Everyone covered" : `${counts[g]} need${counts[g] === 1 ? "s" : ""} attention`}</p>
            </motion.button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search residents or units" className="pl-8" />
        </div>
        {filter !== "all" && (
          <button type="button" onClick={() => setFilter("all")} className="cursor-pointer text-xs text-primary hover:underline">
            Showing residents missing {TRACKED_LABELS[filter]} · show all
          </button>
        )}
      </div>

      {total === 0 ? (
        <Empty className="rounded-xl border border-dashed">
          <EmptyHeader>
            <EmptyMedia variant="icon"><Users /></EmptyMedia>
            <EmptyTitle>No current residents</EmptyTitle>
            <EmptyDescription>Residents who have moved in appear here.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : shown.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">No residents match.</p>
      ) : (
        <div className="divide-y rounded-xl border bg-card">
          {shown.map((r) => (
            <Link key={r._id} to={`/leads/${r._id}?tab=vaccines`} className="flex cursor-pointer flex-col gap-2 p-3 transition-colors hover:bg-muted/40 sm:flex-row sm:items-center">
              <div className="min-w-0 sm:w-56">
                <p className="truncate text-sm font-medium">{r.name}</p>
                {r.unit && <p className="text-xs text-muted-foreground">Unit {r.unit}</p>}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {TRACKED.map((g) => <VaccineStatusPill key={g} label={TRACKED_LABELS[g]} info={r.statuses[g]} />)}
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export default function VaccineTrackerPage() {
  return (
    <div className="mx-auto max-w-5xl p-4 sm:p-6">
      <AuthLoading><Skeleton className="h-48 w-full" /></AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-center gap-4 py-20">
          <p className="text-muted-foreground">Sign in to view resident vaccines.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated><TrackerInner /></Authenticated>
    </div>
  );
}
