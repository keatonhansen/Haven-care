import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { addMonths, isSameMonth } from "date-fns";
import { ChevronLeft, ChevronRight, Heart, Megaphone, PartyPopper, Users } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import CommunityPicker from "@/components/community-picker.tsx";
import { Button } from "@/components/ui/button.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { useLinkParam } from "@/hooks/use-link-param.ts";
import GiveDialog from "./_components/give-dialog.tsx";
import Highlights from "./_components/highlights.tsx";
import ShoutoutFeed from "./_components/shoutout-feed.tsx";
import { monthLabel, monthRange } from "./_lib/board.ts";

function Stat({ icon: Icon, label, value }: { icon: typeof Users; label: string; value: number }) {
  return (
    <div className="rounded-xl border bg-card p-3 min-w-0">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Icon className="w-3.5 h-3.5" />{label}</p>
      <p className="text-lg font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function RecognitionInner() {
  const { homeId, choose } = useHomeCommunity();
  const [month, setMonth] = useState(() => new Date());
  const [givingState, setGiving] = useState(false);
  const [linkedNew, clearLinkedNew] = useLinkParam("new");
  const giving = givingState || linkedNew !== null;
  const stopGiving = () => { setGiving(false); if (linkedNew !== null) clearLinkedNew(); };
  const range = monthRange(month);
  const board = useQuery(api.shoutouts.board, { locationId: homeId, ...range });
  const isCurrent = isSameMonth(month, new Date());

  if (board === undefined) {
    return (
      <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-4">
        <Skeleton className="h-12 w-72" />
        <div className="grid gap-3 grid-cols-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16" />)}</div>
        <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
          <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div>
          <Skeleton className="h-72" />
        </div>
      </div>
    );
  }
  if (!board) {
    return (
      <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-4">
        <div className="flex justify-end"><CommunityPicker value={homeId ?? null} onChange={choose} /></div>
        <p className="text-sm text-muted-foreground">Pick a community to see its shout-outs.</p>
      </div>
    );
  }

  const canGive = isCurrent && board.team.length > 0;
  const label = monthLabel(month);

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-60">
          <h1 className="text-2xl font-bold flex items-center gap-2"><PartyPopper className="w-6 h-6 text-primary" />Staff Recognition</h1>
          <p className="text-sm text-muted-foreground mt-1 text-pretty">Thank a teammate and see who's been making a difference at {board.locationName}.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <CommunityPicker value={board.locationId} onChange={choose} />
          {canGive && <Button onClick={() => setGiving(true)} className="cursor-pointer"><Megaphone className="w-4 h-4" />Give a shout-out</Button>}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Button size="icon" variant="ghost" onClick={() => setMonth((m) => addMonths(m, -1))} className="cursor-pointer" aria-label="Previous month"><ChevronLeft className="size-4" /></Button>
        <span className="font-medium min-w-36 text-center">{label}</span>
        <Button size="icon" variant="ghost" disabled={isCurrent} onClick={() => setMonth((m) => addMonths(m, 1))} className="cursor-pointer" aria-label="Next month"><ChevronRight className="size-4" /></Button>
        {!isCurrent && <Button size="sm" variant="secondary" onClick={() => setMonth(new Date())} className="cursor-pointer">This month</Button>}
      </div>

      <div className="grid gap-3 grid-cols-3">
        <Stat icon={Megaphone} label="Shout-outs" value={board.total} />
        <Stat icon={Users} label="People giving thanks" value={board.givers} />
        <Stat icon={Heart} label="You received" value={board.receivedByMe} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px] items-start">
        <div className="order-2 lg:order-1">
          <ShoutoutFeed feed={board.feed} me={board.me} onGive={() => setGiving(true)} canGive={canGive} />
        </div>
        <div className="order-1 lg:order-2 lg:sticky lg:top-4">
          <Highlights board={board} month={label} />
        </div>
      </div>

      {giving && canGive && <GiveDialog locationId={board.locationId} team={board.team} onClose={stopGiving} />}
    </div>
  );
}

export default function RecognitionPage() {
  return (
    <>
      <AuthLoading><div className="p-6 max-w-5xl mx-auto"><Skeleton className="h-64 w-full" /></div></AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <p className="text-muted-foreground">Sign in to see staff shout-outs.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated><RecognitionInner /></Authenticated>
    </>
  );
}
