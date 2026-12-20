import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { ChevronLeft, ChevronRight, Clock } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { addDays, formatMinutes, payPeriodFor, weekStartFor, workedMinutes } from "@/convex/timeClockLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import ClockCard from "./_components/clock-card.tsx";
import MyPunches from "./_components/my-punches.tsx";
import TimesheetBoard from "./_components/timesheet-board.tsx";
import { shortDay, todayLocal, tzOffset } from "./_lib/format.ts";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";

function MyTime() {
  const today = todayLocal();
  const mine = useQuery(api.timeClock.mine, { today });
  if (mine === undefined) return <div className="space-y-4"><Skeleton className="h-72 w-full" /><Skeleton className="h-40 w-full" /></div>;
  if (mine === null || !mine.hasLocation) {
    return (
      <Empty className="border rounded-xl">
        <EmptyHeader>
          <EmptyMedia variant="icon"><Clock /></EmptyMedia>
          <EmptyTitle>You're not assigned to a community</EmptyTitle>
          <EmptyDescription>Ask an administrator to set your community in the Staff Directory before clocking in.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  const weekStart = weekStartFor(today);
  // Closed punches only; the card adds the open shift live
  const weekMinutes = mine.punches
    .filter((p) => p.clockOutAt && p.workDate >= weekStart)
    .reduce((s, p) => s + workedMinutes(p, Date.now()), 0);
  const periodMinutes = mine.punches.filter((p) => p.workDate >= mine.period.start).reduce((s, p) => s + workedMinutes(p, Date.now()), 0);

  return (
    <div className="grid lg:grid-cols-[minmax(0,420px)_1fr] gap-5 items-start">
      <ClockCard open={mine.open} shifts={mine.shifts} weekMinutes={weekMinutes} />
      <div className="space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-semibold">Pay period {shortDay(mine.period.start)} – {shortDay(mine.period.end)}</h2>
          <span className="text-sm text-muted-foreground tabular-nums">{formatMinutes(periodMinutes)}{mine.approvedAt ? " · approved" : ""}</span>
        </div>
        <MyPunches punches={mine.punches} />
        <p className="text-xs text-muted-foreground">Forgot to clock in or out? Ask your manager to fix it. Changes are recorded.</p>
      </div>
    </div>
  );
}

function Timesheets({ selfId, selfName, isCorporate, defaultLocation }: {
  selfId: Id<"users">; selfName: string; isCorporate: boolean; defaultLocation?: Id<"locations">;
}) {
  const locations = useQuery(api.locations.list);
  const { homeId: picked, choose: setPicked } = useHomeCommunity();
  const [periodStart, setPeriodStart] = useState(() => payPeriodFor(todayLocal()).start);
  const locationId = isCorporate ? picked ?? defaultLocation ?? locations?.[0]?._id : undefined;
  const data = useQuery(api.timeClock.timesheets, isCorporate && !locationId ? "skip" : { locationId, periodStart, tzOffsetMinutes: tzOffset() });
  const period = payPeriodFor(periodStart);
  const isCurrent = period.start === payPeriodFor(todayLocal()).start;
  const locationName = locations?.find((l) => l._id === data?.locationId)?.name ?? "Community";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 rounded-lg border bg-card p-1">
          <Button size="icon" variant="ghost" className="h-8 w-8 cursor-pointer" aria-label="Previous pay period" onClick={() => setPeriodStart(addDays(period.start, -14))}>
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <span className="text-sm font-medium px-2 tabular-nums">{shortDay(period.start)} – {shortDay(period.end)}</span>
          <Button size="icon" variant="ghost" className="h-8 w-8 cursor-pointer" aria-label="Next pay period" disabled={isCurrent} onClick={() => setPeriodStart(addDays(period.start, 14))}>
            <ChevronRight className="w-4 h-4" />
          </Button>
        </div>
        {!isCurrent && <Button size="sm" variant="ghost" onClick={() => setPeriodStart(payPeriodFor(todayLocal()).start)} className="cursor-pointer">Current period</Button>}
        <div className="flex-1" />
        {isCorporate && locations && locationId && (
          <Select value={locationId} onValueChange={(v) => setPicked(v as Id<"locations">)}>
            <SelectTrigger className="h-10 w-full sm:w-44 cursor-pointer" aria-label="Community"><SelectValue /></SelectTrigger>
            <SelectContent>{locations.map((l) => <SelectItem key={l._id} value={l._id}>{l.name}</SelectItem>)}</SelectContent>
          </Select>
        )}
      </div>
      {data === undefined ? (
        <div className="space-y-3">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}</div>
      ) : data === null ? null : !data.locationId ? (
        <Empty className="border rounded-xl">
          <EmptyHeader>
            <EmptyMedia variant="icon"><Clock /></EmptyMedia>
            <EmptyTitle>No community assigned</EmptyTitle>
            <EmptyDescription>Timesheets are reviewed per community.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <TimesheetBoard
          key={`${data.locationId}-${data.period.start}`}
          rows={data.rows}
          period={data.period}
          locationName={locationName}
          preparedBy={selfName}
          selfId={selfId}
          isCorporate={isCorporate}
        />
      )}
    </div>
  );
}

function TimeClockInner() {
  const me = useQuery(api.users.getCurrentUser);
  if (me === undefined) return <Skeleton className="h-72 w-full" />;
  if (!me) return null;
  const isManager = me.role === "corporate" || me.role === "admin" || me.role === "scheduling";
  const isCorporate = me.role === "corporate";

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2"><Clock className="w-6 h-6 text-primary" />Time Clock</h1>
        <p className="text-sm text-muted-foreground">
          {isManager ? "Clock in and out, and review timesheets for payroll." : "Clock in and out, take breaks, and see your hours."}
        </p>
      </div>
      {isManager ? (
        <Tabs defaultValue={isCorporate ? "timesheets" : "mine"}>
          <TabsList>
            <TabsTrigger value="mine" className="cursor-pointer">My time</TabsTrigger>
            <TabsTrigger value="timesheets" className="cursor-pointer">Timesheets</TabsTrigger>
          </TabsList>
          <TabsContent value="mine" className="pt-3"><MyTime /></TabsContent>
          <TabsContent value="timesheets" className="pt-3">
            <Timesheets selfId={me._id} selfName={me.name ?? "Manager"} isCorporate={isCorporate} defaultLocation={me.locationId} />
          </TabsContent>
        </Tabs>
      ) : <MyTime />}
    </div>
  );
}

export default function TimeClockPage() {
  return (
    <div className="max-w-5xl mx-auto px-4 py-6">
      <AuthLoading><Skeleton className="h-72 w-full" /></AuthLoading>
      <Unauthenticated>
        <div className="py-16 text-center space-y-3"><p className="text-muted-foreground">Sign in to use the time clock.</p><SignInButton /></div>
      </Unauthenticated>
      <Authenticated><TimeClockInner /></Authenticated>
    </div>
  );
}
