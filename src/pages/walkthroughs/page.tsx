import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { CalendarCheck, CheckCircle2, ChevronRight, ClipboardCheck, Footprints, Plus, TriangleAlert, Wrench } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { WALKER_LABELS, type Walker, type WalkerStatus } from "@/convex/walkthroughLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import CommunityPicker from "@/components/community-picker.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { cn } from "@/lib/utils.ts";
import { dayLabel, shortDay, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import WalkDialog from "./_components/walk-dialog.tsx";
import WalkDetail from "./_components/walk-detail.tsx";

function StatusCard({ s, canEdit, onStart }: { s: WalkerStatus; canEdit: boolean; onStart: () => void }) {
  const late = !s.doneThisPeriod;
  return (
    <div className={cn(
      "rounded-2xl border p-4 space-y-3",
      s.doneThisPeriod ? "bg-emerald-50/60 border-emerald-300/60 dark:bg-emerald-950/20 dark:border-emerald-800/60" : "bg-card",
    )}>
      <div className="flex items-start gap-3">
        <div className={cn("rounded-xl p-2", s.doneThisPeriod ? "bg-emerald-700 text-white" : "bg-primary/10 text-primary")}>
          {s.doneThisPeriod ? <CheckCircle2 className="w-5 h-5" /> : <Footprints className="w-5 h-5" />}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-xs text-muted-foreground">{WALKER_LABELS[s.walker]}</p>
          <p className="font-semibold">
            {s.doneThisPeriod ? `${s.periodLabel} walk done` : `${s.periodLabel} walk due`}
          </p>
          <p className="text-xs text-muted-foreground">
            {s.lastWalkDate ? `Last walked ${dayLabel(s.lastWalkDate)}` : "No walkthroughs on file yet"}
          </p>
        </div>
      </div>
      {s.missed.length > 0 && (
        <p className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400">
          <TriangleAlert className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          Missed: {s.missed.map((p) => shortDay(p)).join(", ")}
        </p>
      )}
      {canEdit && late && (
        <Button size="sm" className="w-full cursor-pointer" onClick={onStart}><Footprints className="w-4 h-4" />Start walkthrough</Button>
      )}
    </div>
  );
}

function WalkthroughsInner() {
  const { homeId, choose } = useHomeCommunity();
  const data = useQuery(api.walkthroughs.overview, { locationId: homeId ?? undefined, today: todayLocal() });
  const [walking, setWalking] = useState<Walker | null>(null);
  const [open, setOpen] = useState<Id<"walkthroughs"> | null>(null);

  if (data === undefined) {
    return <div className="space-y-4"><div className="grid gap-3 sm:grid-cols-2"><Skeleton className="h-36" /><Skeleton className="h-36" /></div>{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16" />)}</div>;
  }
  if (data === null) return null;
  if (!data.allowed) return <p className="text-sm text-muted-foreground">You don't have access to building walkthroughs. Ask an administrator if you need it.</p>;
  const locationId = data.locationId;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start gap-3">
        <div className="basis-full sm:basis-0 flex-1 min-w-0">
          <h1 className="text-2xl font-bold flex items-center gap-2"><Footprints className="w-6 h-6 text-primary" />Building Walkthroughs</h1>
          <p className="text-sm text-muted-foreground mt-1">The maintenance director and executive director walk the building every Monday and Friday.</p>
        </div>
        <CommunityPicker value={locationId} onChange={choose} />
        {data.canEdit && locationId && (
          <Button onClick={() => setWalking(data.defaultWalker)} className="cursor-pointer"><Plus className="w-4 h-4" />New walkthrough</Button>
        )}
      </div>

      {!locationId ? (
        <p className="text-sm text-muted-foreground">Pick a community to see its walkthroughs.</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            {data.statuses.map((s) => <StatusCard key={s.walker} s={s} canEdit={data.canEdit} onStart={() => setWalking(s.walker)} />)}
          </div>

          <section className="space-y-2">
            <h2 className="text-sm font-semibold flex items-center gap-1.5"><CalendarCheck className="w-4 h-4" />Recent walkthroughs</h2>
            {data.walks.length === 0 ? (
              <Empty className="border rounded-2xl">
                <EmptyHeader>
                  <EmptyMedia variant="icon"><ClipboardCheck /></EmptyMedia>
                  <EmptyTitle>No walkthroughs yet</EmptyTitle>
                  <EmptyDescription>{data.canEdit ? "Do your first Monday or Friday walk." : "Walkthroughs will show here once they're done."}</EmptyDescription>
                </EmptyHeader>
                {data.canEdit && (
                  <EmptyContent><Button size="sm" onClick={() => setWalking(data.defaultWalker)} className="cursor-pointer">Start walkthrough</Button></EmptyContent>
                )}
              </Empty>
            ) : (
              <div className="rounded-2xl border divide-y overflow-hidden">
                {data.walks.map((w) => (
                  <button key={w._id} onClick={() => setOpen(w._id)} className="w-full flex items-center gap-3 p-3 text-left hover:bg-muted/50 cursor-pointer">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium">{dayLabel(w.walkDate)} · {WALKER_LABELS[w.walker]}</p>
                      <p className="text-xs text-muted-foreground truncate">{w.walkedByName} · {w.checked} items checked</p>
                    </div>
                    {w.workOrders > 0 && (
                      <span className="hidden sm:inline-flex items-center gap-1 text-xs text-muted-foreground"><Wrench className="w-3.5 h-3.5" />{w.workOrders}</span>
                    )}
                    <span className={cn("text-xs font-medium", w.issueCount ? "text-destructive" : "text-emerald-700 dark:text-emerald-400")}>
                      {w.issueCount ? `${w.issueCount} problem${w.issueCount === 1 ? "" : "s"}` : "All clear"}
                    </span>
                    <ChevronRight className="w-4 h-4 text-muted-foreground" />
                  </button>
                ))}
              </div>
            )}
          </section>
          {walking && <WalkDialog locationId={locationId} walker={walking} onClose={() => setWalking(null)} />}
          {open && <WalkDetail id={open} onClose={() => setOpen(null)} />}
        </>
      )}
    </div>
  );
}

export default function WalkthroughsPage() {
  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto">
      <AuthLoading><Skeleton className="h-64 w-full" /></AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <p className="text-muted-foreground">Sign in to see building walkthroughs.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated><WalkthroughsInner /></Authenticated>
    </div>
  );
}
