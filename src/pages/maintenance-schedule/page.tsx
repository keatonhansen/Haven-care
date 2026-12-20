import { useMemo, useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { useSearchParams } from "react-router-dom";
import { CalendarCheck, Plus, Search } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { PM_GROUPS } from "@/convex/pmScheduleLogic.ts";
import type { PmLevel } from "@/convex/pmScheduleLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import CommunityPicker from "@/components/community-picker.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { cn } from "@/lib/utils.ts";
import TaskRow from "./_components/task-row.tsx";
import AddTaskDialog from "./_components/add-task-dialog.tsx";
import { LEVEL_BAR, isAttention, localToday, summarize, withStatus } from "./_lib/schedule.ts";

// Worst first, so overdue work rises to the top of each group
const ORDER: Record<PmLevel, number> = { overdue: 0, never: 1, soon: 2, ok: 3, seasonal: 4 };

function StatTile({ value, label, level, active, onClick }: { value: number; label: string; level: PmLevel; active: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={cn("relative overflow-hidden rounded-xl border bg-card p-3 text-left cursor-pointer transition-colors hover:bg-muted/50", active && "ring-2 ring-primary")}>
      <span className={cn("absolute inset-x-0 top-0 h-1", LEVEL_BAR[level])} aria-hidden />
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </button>
  );
}

function ScheduleInner() {
  const { homeId, choose } = useHomeCommunity();
  const [params, setParams] = useSearchParams();
  const dueOnly = params.get("due") === "1";
  const [level, setLevel] = useState<PmLevel | null>(null);
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [today] = useState(localToday);
  const data = useQuery(api.pmSchedule.schedule, { locationId: homeId, today });

  const tasks = useMemo(() => (data ? withStatus(data.tasks, today) : []), [data, today]);
  const counts = summarize(tasks);
  const term = search.trim().toLowerCase();
  const visible = tasks
    .filter((t) => !dueOnly || isAttention(t))
    .filter((t) => !level || t.status.level === level || (level === "ok" && t.status.level === "seasonal"))
    .filter((t) => !term || t.name.toLowerCase().includes(term));

  const setDueOnly = (on: boolean) => setParams(on ? { due: "1" } : {}, { replace: true });
  const toggleLevel = (l: PmLevel) => setLevel((cur) => (cur === l ? null : l));

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start gap-3">
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-bold flex items-center gap-2"><CalendarCheck className="w-6 h-6 text-primary" />PM Schedule</h1>
          <p className="text-sm text-muted-foreground mt-1 max-w-2xl text-pretty">
            Your written preventive maintenance schedule (R432-270-25). The rule sets no intervals except the hot water range, so these are
            suggested starting points. Adjust them to manufacturer specifications, contractor advice and your fire marshal.
          </p>
        </div>
        <CommunityPicker value={data?.locationId ?? homeId ?? null} onChange={choose} />
      </div>

      {data === undefined ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
          {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}
        </div>
      ) : data === null || !data.locationId ? (
        <p className="text-sm text-muted-foreground">Pick a community to see its schedule.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <StatTile value={counts.overdue} label="Overdue" level="overdue" active={level === "overdue"} onClick={() => toggleLevel("overdue")} />
            <StatTile value={counts.never} label="Not logged yet" level="never" active={level === "never"} onClick={() => toggleLevel("never")} />
            <StatTile value={counts.soon} label="Due soon" level="soon" active={level === "soon"} onClick={() => toggleLevel("soon")} />
            <StatTile value={counts.ok} label="On track" level="ok" active={level === "ok"} onClick={() => toggleLevel("ok")} />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-48">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search tasks" className="pl-8" />
            </div>
            <div className="flex items-center gap-2">
              <Switch id="due-only" checked={dueOnly} onCheckedChange={setDueOnly} className="cursor-pointer" />
              <Label htmlFor="due-only" className="cursor-pointer">Due soon or overdue only</Label>
            </div>
            {data.canEdit && (
              <Button size="sm" onClick={() => setAdding(true)} className="cursor-pointer"><Plus className="w-4 h-4" />Add task</Button>
            )}
          </div>

          {visible.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon"><CalendarCheck /></EmptyMedia>
                <EmptyTitle>{dueOnly || level ? "Nothing to show here" : "No matching tasks"}</EmptyTitle>
                <EmptyDescription>{dueOnly ? "Every task is on track. Nice work." : "Try a different search or filter."}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="space-y-8">
              {PM_GROUPS.map((g) => {
                const list = visible.filter((t) => t.group === g.key).sort((a, b) => ORDER[a.status.level] - ORDER[b.status.level]);
                if (list.length === 0) return null;
                return (
                  <section key={g.key} className="space-y-2">
                    <div>
                      <h2 className="text-base font-semibold">{g.label}</h2>
                      <p className="text-xs text-muted-foreground">{g.rule}</p>
                    </div>
                    <div className="space-y-2">
                      {list.map((t) => <TaskRow key={t.key} task={t} locationId={data.locationId} canEdit={data.canEdit} />)}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
          {adding && <AddTaskDialog locationId={data.locationId} onClose={() => setAdding(false)} />}
        </>
      )}
    </div>
  );
}

export default function MaintenanceSchedulePage() {
  return (
    <>
      <AuthLoading><div className="p-6 max-w-5xl mx-auto"><Skeleton className="h-64 w-full" /></div></AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <p className="text-muted-foreground">Sign in to view the maintenance schedule.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated><ScheduleInner /></Authenticated>
    </>
  );
}
