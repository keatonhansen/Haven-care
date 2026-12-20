import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { BedDouble, CheckCircle2, ListChecks } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import CommunityPicker from "@/components/community-picker.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { cn } from "@/lib/utils.ts";
import UnitChecklist from "./_components/unit-checklist.tsx";

function TurnoverInner() {
  const { homeId, choose } = useHomeCommunity();
  const data = useQuery(api.turnover.list, { locationId: homeId });
  const [picked, setPicked] = useState<Id<"rooms"> | null>(null);
  const units = data?.units ?? [];
  const selected = units.find((u) => u.roomId === picked) ?? units[0] ?? null;

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start gap-3">
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-bold flex items-center gap-2"><ListChecks className="w-6 h-6 text-primary" />Unit Turnover</h1>
          <p className="text-sm text-muted-foreground mt-1 max-w-2xl text-pretty">
            The make-ready checklist for each apartment in Turnover on the census board. A unit is ready for move-in once all 11 steps are done.
          </p>
        </div>
        <CommunityPicker value={data?.locationId ?? homeId ?? null} onChange={choose} />
      </div>

      {data === undefined ? (
        <div className="space-y-3">
          <div className="flex gap-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-14 w-32" />)}</div>
          <Skeleton className="h-96 w-full" />
        </div>
      ) : data === null || !data.locationId ? (
        <p className="text-sm text-muted-foreground">Pick a community to see its apartments in turnover.</p>
      ) : units.length === 0 ? (
        <Empty className="border rounded-xl">
          <EmptyHeader>
            <EmptyMedia variant="icon"><BedDouble /></EmptyMedia>
            <EmptyTitle>No apartments in turnover</EmptyTitle>
            <EmptyDescription>When a resident moves out, or an apartment is set to Turnover on the census board, its checklist shows up here.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent><Button asChild size="sm" className="cursor-pointer"><Link to="/census">Open census board</Link></Button></EmptyContent>
        </Empty>
      ) : (
        <>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {units.map((u) => (
              <button key={u.roomId} type="button" onClick={() => setPicked(u.roomId)} aria-pressed={selected?.roomId === u.roomId}
                className={cn("shrink-0 rounded-xl border bg-card px-3 py-2 text-left cursor-pointer transition-shadow hover:shadow-md min-w-28",
                  selected?.roomId === u.roomId && "ring-2 ring-primary")}>
                <p className="text-sm font-semibold tabular-nums">Apt {u.roomNumber}</p>
                <p className={cn("text-xs flex items-center gap-1", u.ready ? "text-emerald-700 dark:text-emerald-400 font-medium" : "text-muted-foreground")}>
                  {u.ready ? <><CheckCircle2 className="size-3" />Ready</> : `${u.done}/${u.total} steps`}
                </p>
              </button>
            ))}
          </div>
          {selected && <UnitChecklist key={selected.roomId} unit={selected} />}
        </>
      )}
    </div>
  );
}

export default function TurnoverPage() {
  return (
    <>
      <AuthLoading><div className="p-6 max-w-5xl mx-auto"><Skeleton className="h-64 w-full" /></div></AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <p className="text-muted-foreground">Sign in to view unit turnover.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated><TurnoverInner /></Authenticated>
    </>
  );
}
