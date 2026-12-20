import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { BellRing, ClipboardPen, Clock, Plus, Timer } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { DEFAULT_GOAL_MINUTES, GOAL_CHOICES, durationLabel, waitSeconds } from "@/convex/callLightLogic.ts";
import CommunityPicker from "@/components/community-picker.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { cn } from "@/lib/utils.ts";
import { useNow } from "@/pages/time-clock/_lib/use-now.ts";
import CallDialog from "./_components/call-dialog.tsx";
import CallHistory from "./_components/call-history.tsx";
import CallRow from "./_components/call-row.tsx";
import OpenCallCard from "./_components/open-call-card.tsx";
import ResponseReport from "./_components/response-report.tsx";
import { TONE_TEXT, readGoal, saveGoal, waitTone } from "./_lib/call-light-lib.ts";

function Stat({ icon: Icon, label, value, className }: { icon: typeof Clock; label: string; value: string | number; className?: string }) {
  return (
    <div className="rounded-xl border bg-card p-3">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Icon className="w-3.5 h-3.5" />{label}</p>
      <p className={cn("text-lg font-semibold tabular-nums", className)}>{value}</p>
    </div>
  );
}

function CallLightsInner() {
  const { homeId, choose } = useHomeCommunity();
  const data = useQuery(api.callLights.board, { locationId: homeId });
  const now = useNow(1000);
  const [dialog, setDialog] = useState<"live" | "past" | null>(null);
  const [tab, setTab] = useState("live");
  const [goal, setGoal] = useState(() => readGoal(DEFAULT_GOAL_MINUTES));

  if (data === undefined) {
    return (
      <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-4">
        <Skeleton className="h-12 w-72" />
        <div className="grid gap-3 grid-cols-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16" />)}</div>
        {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}
      </div>
    );
  }
  if (!data) {
    return (
      <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-4">
        <div className="flex justify-end"><CommunityPicker value={homeId ?? null} onChange={choose} /></div>
        <p className="text-sm text-muted-foreground">Pick a community to see its call lights.</p>
      </div>
    );
  }

  const nowIso = new Date(now).toISOString();
  const longest = data.open.length ? waitSeconds(data.open[0].calledAt, nowIso) : 0;
  const overGoal = data.open.filter((c) => waitSeconds(c.calledAt, nowIso) > goal * 60).length;
  const onGoal = (v: string) => {
    const n = Number(v);
    setGoal(n);
    saveGoal(n);
  };

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-6">
      <div className="no-print flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-60">
          <h1 className="text-2xl font-bold flex items-center gap-2"><BellRing className="w-6 h-6 text-primary" />Call Lights</h1>
          <p className="text-sm text-muted-foreground mt-1 text-pretty">Time every call from light on to answered, and see where waits run long.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <CommunityPicker value={data.locationId} onChange={choose} />
          <Select value={String(goal)} onValueChange={onGoal}>
            <SelectTrigger className="w-36 cursor-pointer" aria-label="Response goal"><Timer className="w-4 h-4" /><SelectValue /></SelectTrigger>
            <SelectContent>{GOAL_CHOICES.map((g) => <SelectItem key={g} value={String(g)}>Goal: {g} min</SelectItem>)}</SelectContent>
          </Select>
          <Button variant="secondary" onClick={() => setDialog("past")} className="cursor-pointer"><ClipboardPen className="w-4 h-4" />Enter past call</Button>
          <Button onClick={() => setDialog("live")} className="cursor-pointer"><Plus className="w-4 h-4" />Call light on</Button>
        </div>
      </div>

      <div className="no-print grid gap-3 grid-cols-3">
        <Stat icon={BellRing} label="Waiting now" value={data.open.length} className={data.open.length ? TONE_TEXT.warn : undefined} />
        <Stat icon={Clock} label="Longest wait" value={data.open.length ? durationLabel(longest) : "—"} className={data.open.length ? TONE_TEXT[waitTone(longest, goal)] : undefined} />
        <Stat icon={Timer} label={`Over ${goal} min`} value={overGoal} className={overGoal ? TONE_TEXT.late : undefined} />
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="no-print">
          <TabsTrigger value="live" className="cursor-pointer">Live{data.open.length ? ` (${data.open.length})` : ""}</TabsTrigger>
          <TabsTrigger value="report" className="cursor-pointer">Response report</TabsTrigger>
          <TabsTrigger value="history" className="cursor-pointer">History</TabsTrigger>
        </TabsList>
        <TabsContent value="live" className="pt-4 space-y-6">
          {data.open.length === 0 ? (
            <Empty className="border border-dashed rounded-xl">
              <EmptyHeader>
                <EmptyMedia variant="icon"><BellRing /></EmptyMedia>
                <EmptyTitle>No calls waiting</EmptyTitle>
                <EmptyDescription>When a light comes on, start the timer here. Tap Answered when someone reaches the resident.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button size="sm" onClick={() => setDialog("live")} className="cursor-pointer"><Plus className="w-4 h-4" />Call light on</Button>
              </EmptyContent>
            </Empty>
          ) : (
            <div className="space-y-2">
              {data.open.map((c) => (
                <OpenCallCard key={c._id} call={c} nowMs={now} goalMinutes={goal} canDelete={data.canManage || c.loggedById === data.myUserId} />
              ))}
            </div>
          )}
          {data.answered.length > 0 && (
            <div className="space-y-2">
              <h2 className="text-sm font-semibold text-muted-foreground">Recently answered</h2>
              {data.answered.map((c) => <CallRow key={c._id} call={c} goalMinutes={goal} canDelete={data.canManage} showDate />)}
            </div>
          )}
        </TabsContent>
        <TabsContent value="report" className="pt-4">
          {tab === "report" && <ResponseReport locationId={data.locationId} goalMinutes={goal} />}
        </TabsContent>
        <TabsContent value="history" className="pt-4">
          {tab === "history" && <CallHistory locationId={data.locationId} goalMinutes={goal} canManage={data.canManage} />}
        </TabsContent>
      </Tabs>

      {dialog && <CallDialog locationId={data.locationId} past={dialog === "past"} onClose={() => setDialog(null)} />}
    </div>
  );
}

export default function CallLightsPage() {
  return (
    <>
      <AuthLoading><div className="p-6 max-w-5xl mx-auto"><Skeleton className="h-64 w-full" /></div></AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <p className="text-muted-foreground">Sign in to view call lights.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated><CallLightsInner /></Authenticated>
    </>
  );
}
