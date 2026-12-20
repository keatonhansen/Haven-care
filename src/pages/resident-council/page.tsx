import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Authenticated, AuthLoading, Unauthenticated, usePaginatedQuery, useQuery } from "convex/react";
import { AlarmClock, CalendarDays, CalendarPlus, ChevronRight, Clock, Landmark, MapPin, MessageSquareWarning, Users } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { isConcernOverdue } from "@/convex/councilLogic.ts";
import CommunityPicker from "@/components/community-picker.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { displayDate, localToday } from "@/lib/day.ts";
import { cn } from "@/lib/utils.ts";
import { plural } from "@/lib/plural.ts";
import ConcernCard from "./_components/concern-card.tsx";
import MeetingDialog from "./_components/meeting-dialog.tsx";
import { MEETING_STATUS, timeLabel, type Board } from "./_lib/council.ts";

function Stat({ icon: Icon, label, value, tone }: { icon: typeof Users; label: string; value: string | number; tone?: "red" }) {
  return (
    <div className="rounded-xl border bg-card p-3 min-w-0">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Icon className="w-3.5 h-3.5" />{label}</p>
      <p className={cn("text-lg font-semibold tabular-nums truncate", tone === "red" && "text-red-700 dark:text-red-400")}>{value}</p>
    </div>
  );
}

function MeetingList({ locationId, canManage, onSchedule }: { locationId: Id<"locations">; canManage: boolean; onSchedule: () => void }) {
  const { results, status, loadMore } = usePaginatedQuery(api.council.meetings, { locationId }, { initialNumItems: 20 });
  const today = localToday();

  if (status === "LoadingFirstPage") return <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>;
  if (status === "Exhausted" && results.length === 0) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon"><Landmark /></EmptyMedia>
          <EmptyTitle>No council meetings yet</EmptyTitle>
          <EmptyDescription>Schedule the first meeting to start keeping minutes and tracking concerns.</EmptyDescription>
        </EmptyHeader>
        {canManage && <EmptyContent><Button size="sm" onClick={onSchedule} className="cursor-pointer"><CalendarPlus className="w-4 h-4" />Schedule meeting</Button></EmptyContent>}
      </Empty>
    );
  }
  return (
    <div className="space-y-2">
      {results.map((m) => {
        const s = MEETING_STATUS[m.status];
        const needsMinutes = m.status === "scheduled" && m.meetingDate <= today;
        return (
          <Link key={m._id} to={`/resident-council/${m._id}`}
            className="flex items-center gap-3 rounded-xl border bg-card p-4 hover:bg-muted/50 transition-colors cursor-pointer">
            <div className="flex-1 min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-medium">{displayDate(m.meetingDate)}</p>
                <Badge className={cn("border-0", s.className)}>{s.label}</Badge>
                {needsMinutes && <Badge className="border-0 bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">Minutes needed</Badge>}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
                {m.startTime && <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" />{timeLabel(m.startTime)}</span>}
                {m.place && <span className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />{m.place}</span>}
                {m.status === "held" && <span className="flex items-center gap-1"><Users className="w-3.5 h-3.5" />{plural(m.attendeeCount, "resident")}</span>}
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
          </Link>
        );
      })}
      {status === "CanLoadMore" && <Button variant="secondary" onClick={() => loadMore(20)} className="cursor-pointer w-full">Load more</Button>}
      {status === "LoadingMore" && <Skeleton className="h-20" />}
    </div>
  );
}

function OpenConcerns({ board }: { board: Board }) {
  if (board.openConcerns.length === 0) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon"><MessageSquareWarning /></EmptyMedia>
          <EmptyTitle>No open concerns</EmptyTitle>
          <EmptyDescription>Every concern raised at council has a response.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <div className="grid gap-3">
      {board.openConcerns.map((c) => <ConcernCard key={c._id} concern={c} staff={board.staff} canManage={board.canManage} meId={board.meId} showMeeting />)}
    </div>
  );
}

function CouncilInner() {
  const { homeId, choose } = useHomeCommunity();
  const board = useQuery(api.council.board, { locationId: homeId });
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "concerns" ? "concerns" : "meetings";
  const [scheduling, setScheduling] = useState(false);
  const navigate = useNavigate();

  if (board === undefined) {
    return (
      <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-4">
        <Skeleton className="h-12 w-72" />
        <div className="grid gap-3 grid-cols-2 sm:grid-cols-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16" />)}</div>
        {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}
      </div>
    );
  }
  if (!board) {
    return (
      <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-4">
        <div className="flex justify-end"><CommunityPicker value={homeId ?? null} onChange={choose} /></div>
        <p className="text-sm text-muted-foreground">Pick a community to see its resident council.</p>
      </div>
    );
  }

  const today = localToday();
  const overdue = board.openConcerns.filter((c) => isConcernOverdue(c, today)).length;
  const unowned = board.openConcerns.filter((c) => !c.ownerId).length;

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-6">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-60">
          <h1 className="text-2xl font-bold flex items-center gap-2"><Landmark className="w-6 h-6 text-primary" />Resident Council</h1>
          <p className="text-sm text-muted-foreground mt-1 text-pretty">Meetings, minutes, and every concern residents raise, followed through to a response.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <CommunityPicker value={board.locationId} onChange={choose} />
          {board.canManage && <Button onClick={() => setScheduling(true)} className="cursor-pointer"><CalendarPlus className="w-4 h-4" />Schedule meeting</Button>}
        </div>
      </div>

      <div className="grid gap-3 grid-cols-3">
        <Stat icon={MessageSquareWarning} label="Open" value={board.openConcerns.length} />
        <Stat icon={AlarmClock} label="Overdue" value={overdue} tone={overdue > 0 ? "red" : undefined} />
        <Stat icon={CalendarDays} label="No owner" value={unowned} />
      </div>

      <Tabs value={tab} onValueChange={(v) => setParams(v === "meetings" ? {} : { tab: v }, { replace: true })}>
        <TabsList>
          <TabsTrigger value="meetings" className="cursor-pointer">Meetings</TabsTrigger>
          <TabsTrigger value="concerns" className="cursor-pointer">Open concerns{board.openConcerns.length ? ` (${board.openConcerns.length})` : ""}</TabsTrigger>
        </TabsList>
        <TabsContent value="meetings" className="pt-4">
          <MeetingList locationId={board.locationId} canManage={board.canManage} onSchedule={() => setScheduling(true)} />
        </TabsContent>
        <TabsContent value="concerns" className="pt-4"><OpenConcerns board={board} /></TabsContent>
      </Tabs>

      {scheduling && (
        <MeetingDialog mode="create" locationId={board.locationId} onClose={() => setScheduling(false)}
          onCreated={(id) => navigate(`/resident-council/${id}`)} />
      )}
    </div>
  );
}

export default function ResidentCouncilPage() {
  return (
    <>
      <AuthLoading><div className="p-6 max-w-4xl mx-auto"><Skeleton className="h-64 w-full" /></div></AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <p className="text-muted-foreground">Sign in to view the resident council.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated><CouncilInner /></Authenticated>
    </>
  );
}
