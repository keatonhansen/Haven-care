import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { LayoutGrid, ListTodo, Plus, UsersRound } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { StatusBadge } from "@/components/status-badge.tsx";
import NameAvatar from "@/components/name-avatar.tsx";
import { CprBadge, DacsBadge } from "@/components/staff-readiness/readiness-badges.tsx";
import CprCoverageAlert from "@/components/staff-readiness/cpr-coverage-alert.tsx";
import { useQuickAssign } from "@/components/quick-assign/quick-assign-context.ts";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { localDay } from "@/lib/med-safety.ts";
import { cn } from "@/lib/utils.ts";
import type { StatusTone } from "@/lib/status-tones.ts";

type StatusFilter = "open" | "todo" | "in_progress" | "done" | "cancelled" | "all";
const STATUS_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
  { value: "open", label: "Open (to do + in progress)" },
  { value: "todo", label: "To do" },
  { value: "in_progress", label: "In progress" },
  { value: "done", label: "Done" },
  { value: "cancelled", label: "Cancelled" },
  { value: "all", label: "All statuses" },
];
const STATUS_LABEL: Record<string, string> = { todo: "To do", in_progress: "In progress", done: "Done", cancelled: "Cancelled" };
const PRIORITY_TONE: Record<string, StatusTone> = { urgent: "critical", normal: "info", low: "info" };
// More than this many open tasks reads as a heavy load
const HEAVY_LOAD = 8;

function Board() {
  const { homeId } = useHomeCommunity();
  const quickAssign = useQuickAssign();
  const [today] = useState(() => localDay(new Date()));
  const [status, setStatus] = useState<StatusFilter>("open");
  const [department, setDepartment] = useState("all");
  const [assignee, setAssignee] = useState("all");
  const data = useQuery(api.quickAssign.board, {
    locationId: homeId, today,
    status: status === "all" ? undefined : status,
    department: department === "all" ? undefined : department,
    assignee: assignee === "all" ? undefined : assignee === "unassigned" ? "unassigned" : (assignee as Id<"users">),
  });

  if (data === undefined) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-full" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28" />)}</div>
        {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}
      </div>
    );
  }
  if (data === null) return <p className="py-10 text-center text-sm text-muted-foreground">Pick a community to see its board.</p>;

  const cards = data.staff.filter((s) => (department === "all" || s.department === department) && (assignee === "all" || assignee === "unassigned" || s.id === assignee));

  return (
    <div className="space-y-5">
      <CprCoverageAlert locationId={data.locationId} days={2} />

      <div className="flex flex-wrap items-center gap-2">
        <Select value={status} onValueChange={(v) => setStatus(v as StatusFilter)}>
          <SelectTrigger className="w-56 cursor-pointer" aria-label="Status"><SelectValue /></SelectTrigger>
          <SelectContent>{STATUS_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={department} onValueChange={setDepartment}>
          <SelectTrigger className="w-48 cursor-pointer" aria-label="Department"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All departments</SelectItem>
            {data.departments.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={assignee} onValueChange={setAssignee}>
          <SelectTrigger className="w-52 cursor-pointer" aria-label="Assignee"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Everyone</SelectItem>
            <SelectItem value="unassigned">Unassigned</SelectItem>
            {data.staff.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <div className="flex-1" />
        <Button onClick={quickAssign.open} className="cursor-pointer"><Plus className="size-4" />Quick Assign</Button>
      </div>

      <section className="space-y-2" aria-labelledby="staff-heading">
        <h2 id="staff-heading" className="flex items-center gap-2 text-sm font-semibold"><UsersRound className="size-4 text-primary" />Staff ({cards.length})</h2>
        {cards.length === 0 ? (
          <p className="rounded-lg border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">No staff match these filters.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {cards.map((s) => (
              <button key={s.id} type="button" onClick={() => setAssignee(assignee === s.id ? "all" : s.id)} aria-pressed={assignee === s.id}
                className={cn("rounded-xl border bg-card p-3 text-left cursor-pointer transition-colors hover:bg-accent/40", assignee === s.id && "ring-2 ring-primary")}>
                <div className="flex items-center gap-2">
                  <NameAvatar name={s.name} className="size-8" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{s.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{s.title ?? s.department ?? s.role?.replace(/_/g, " ")}</p>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {s.onShift ? <StatusBadge tone="success">On shift</StatusBadge> : <StatusBadge tone="info">Off shift</StatusBadge>}
                  <DacsBadge status={s.dacs} short />
                  <CprBadge active={s.cprActive} />
                </div>
                <p className={cn("mt-2 text-xs tabular-nums", s.openTasks > HEAVY_LOAD ? "font-semibold text-amber-800" : "text-muted-foreground")}>
                  {s.openTasks} open task{s.openTasks === 1 ? "" : "s"}{s.urgentTasks ? ` · ${s.urgentTasks} urgent` : ""}
                </p>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-2" aria-labelledby="tasks-heading">
        <h2 id="tasks-heading" className="flex items-center gap-2 text-sm font-semibold"><ListTodo className="size-4 text-primary" />Tasks ({data.tasks.length}{data.truncated ? "+" : ""})</h2>
        {data.tasks.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon"><ListTodo /></EmptyMedia>
              <EmptyTitle>No tasks match</EmptyTitle>
              <EmptyDescription>Change the filters or hand off something new with Quick Assign.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <Card className="py-0">
            <CardContent className="px-0">
              <ul className="divide-y">
                {data.tasks.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{t.title}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {t.assigneeName ?? "Unassigned"}{t.residentName ? ` · ${t.residentName}` : ""}{t.dueDate ? ` · due ${t.dueDate}` : ""}
                      </p>
                    </div>
                    {t.priority === "urgent" && <StatusBadge tone={PRIORITY_TONE[t.priority]}>Urgent</StatusBadge>}
                    <StatusBadge tone={t.status === "done" ? "success" : t.status === "in_progress" ? "warning" : "info"}>{STATUS_LABEL[t.status]}</StatusBadge>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
      </section>
    </div>
  );
}

/** Quick-Assign Staff & Task Board: live load and DACS / CPR readiness per staff member. */
export default function QuickAssignBoardPage() {
  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 md:p-6">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold"><LayoutGrid className="size-5 text-primary" />Staff &amp; Task Board</h1>
        <p className="text-sm text-muted-foreground">Who's on shift, how loaded they are, and whether they're DACS-cleared and CPR-certified.</p>
      </div>
      <AuthLoading><Skeleton className="h-64 w-full" /></AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-center gap-3 py-16"><p className="text-muted-foreground">Sign in to see the board.</p><SignInButton /></div>
      </Unauthenticated>
      <Authenticated><Board /></Authenticated>
    </div>
  );
}
