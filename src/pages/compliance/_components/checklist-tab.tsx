import { useState } from "react";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { format } from "date-fns";
import { toast } from "sonner";
import {
  AlertTriangle, CheckCircle2, Circle, ClipboardList, Clock, ExternalLink, History, Info, Pencil, Plus, Power, Undo2,
} from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { CADENCES, CADENCE_LABELS, LINK_TARGETS, type Cadence } from "@/convex/complianceChecklistLogic.ts";
import type { FunctionReturnType } from "convex/server";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Progress } from "@/components/ui/progress.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import CommunityPicker from "@/components/community-picker.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { cn } from "@/lib/utils.ts";
import SignOffDialog, { errorText, type SignOffTarget } from "./sign-off-dialog.tsx";
import ItemDialog from "./item-dialog.tsx";

type Data = NonNullable<FunctionReturnType<typeof api.complianceChecklist.list>>;
type Row = Data["items"][number];

const STATUS_STYLE: Record<Row["status"], { label: string; className: string }> = {
  complete: { label: "Complete", className: "bg-emerald-100 text-emerald-800" },
  exception: { label: "Exception", className: "bg-amber-100 text-amber-800" },
  open: { label: "Open", className: "bg-muted text-muted-foreground" },
  due_today: { label: "Due today", className: "bg-sky-100 text-sky-800" },
  overdue: { label: "Overdue", className: "bg-red-100 text-red-800" },
};

function StatusIcon({ status }: { status: Row["status"] }) {
  if (status === "complete") return <CheckCircle2 className="w-5 h-5 text-emerald-700" />;
  if (status === "exception") return <AlertTriangle className="w-5 h-5 text-amber-700" />;
  if (status === "overdue") return <Clock className="w-5 h-5 text-red-700" />;
  return <Circle className="w-5 h-5 text-muted-foreground/50" />;
}

const timeOf = (iso: string) => format(new Date(iso), "MMM d, h:mm a");

function ChecklistRow({ row, meId, canManage, onSign, onEdit }: {
  row: Row;
  meId: Id<"users"> | undefined;
  canManage: boolean;
  onSign: (t: SignOffTarget) => void;
  onEdit: (item: Doc<"compliance_items">) => void;
}) {
  const undo = useMutation(api.complianceChecklist.undoSignOff);
  const setActive = useMutation(api.complianceChecklist.setActive);
  const [busy, setBusy] = useState(false);
  const { item, signoff, previous, evidence } = row;
  const style = STATUS_STYLE[row.status];
  const target = (which: "current" | "previous", status: "complete" | "exception"): SignOffTarget => ({
    itemId: item._id, title: item.title, detail: item.detail, which, status,
    period: which === "current" ? row.period : previous.period,
  });

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try { await fn(); toast.success(done); } catch (err) { toast.error(errorText(err, "Something went wrong.")); }
    setBusy(false);
  };

  return (
    <div className={cn("flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-start", !item.isActive && "opacity-60")}>
      <div className="flex flex-1 min-w-0 gap-3">
        <div className="pt-0.5 shrink-0"><StatusIcon status={row.status} /></div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="font-medium leading-snug">{item.title}</p>
            {!item.isActive && <Badge variant="secondary">Off</Badge>}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            {item.ruleRef && (
              <span className="inline-flex items-center gap-1 rounded-full border border-primary/20 bg-primary/5 px-2 py-0.5 text-primary">
                <Info className="w-3 h-3" />{item.ruleRef}
              </span>
            )}
            <span>{item.category}</span>
            <span aria-hidden>·</span>
            <span>{item.ownerRole}</span>
            <span aria-hidden>·</span>
            <span>Due {format(new Date(`${row.period.end}T12:00:00`), "MMM d")}</span>
          </div>
          {evidence && item.linkKey && (
            <Link
              to={LINK_TARGETS[item.linkKey].href}
              className={cn(
                "inline-flex items-center gap-1.5 text-xs font-medium hover:underline cursor-pointer",
                evidence.ok ? "text-emerald-700" : "text-amber-700",
              )}
            >
              {evidence.ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
              {LINK_TARGETS[item.linkKey].label}: {evidence.summary}
              <ExternalLink className="w-3 h-3" />
            </Link>
          )}
          {signoff && (
            <p className="text-xs text-muted-foreground">
              {signoff.completedByName} · {timeOf(signoff.completedAt)}
              {signoff.notes && <span className="block italic text-foreground/80">“{signoff.notes}”</span>}
            </p>
          )}
          {item.isActive && previous.missed && (
            <button
              type="button"
              onClick={() => onSign(target("previous", "complete"))}
              className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:underline cursor-pointer"
            >
              <AlertTriangle className="w-3.5 h-3.5" />Not signed for {previous.period.label}. Sign off late
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 pl-8 sm:pl-0 sm:justify-end shrink-0">
        <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", style.className)}>{style.label}</span>
        {item.isActive && !signoff && (
          <>
            <Button size="sm" onClick={() => onSign(target("current", "complete"))} className="cursor-pointer">
              <CheckCircle2 className="w-4 h-4" />Complete
            </Button>
            <Button size="sm" variant="secondary" onClick={() => onSign(target("current", "exception"))} className="cursor-pointer">
              Exception
            </Button>
          </>
        )}
        {signoff && (signoff.completedById === meId || canManage) && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => undo({ signoffId: signoff._id }), "Sign-off undone")} className="cursor-pointer">
            {busy ? <Spinner /> : <Undo2 className="w-4 h-4" />}Undo
          </Button>
        )}
        {canManage && (
          <>
            <Button size="icon" variant="ghost" aria-label="Edit item" onClick={() => onEdit(item)} className="size-8 cursor-pointer">
              <Pencil className="w-4 h-4" />
            </Button>
            <Button
              size="icon" variant="ghost" aria-label={item.isActive ? "Turn off" : "Turn on"} disabled={busy}
              onClick={() => run(() => setActive({ itemId: item._id, isActive: !item.isActive }), item.isActive ? "Item turned off" : "Item turned on")}
              className="size-8 cursor-pointer"
            >
              <Power className="w-4 h-4" />
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

function HistoryList({ locationId }: { locationId: Id<"locations"> }) {
  const { results, status, loadMore } = usePaginatedQuery(api.complianceChecklist.history, { locationId }, { initialNumItems: 30 });
  if (status === "LoadingFirstPage") {
    return <div className="space-y-2">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>;
  }
  if (status === "Exhausted" && results.length === 0) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon"><History /></EmptyMedia>
          <EmptyTitle>No sign-offs yet</EmptyTitle>
          <EmptyDescription>Completed and exception sign-offs will be listed here.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <div className="space-y-3">
      <div className="divide-y overflow-hidden rounded-xl border bg-card">
        {results.map((s) => (
          <div key={s._id} className="flex items-start gap-3 px-4 py-3">
            {s.status === "complete"
              ? <CheckCircle2 className="mt-0.5 w-4 h-4 shrink-0 text-emerald-700" />
              : <AlertTriangle className="mt-0.5 w-4 h-4 shrink-0 text-amber-700" />}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{s.title}</p>
              <p className="text-xs text-muted-foreground">
                {s.periodLabel}{s.ruleRef && ` · ${s.ruleRef}`} · {s.completedByName} · {timeOf(s.completedAt)}
              </p>
              {s.notes && <p className="text-xs italic text-foreground/80">“{s.notes}”</p>}
            </div>
          </div>
        ))}
      </div>
      {status !== "Exhausted" && (
        <Button variant="secondary" size="sm" disabled={status === "LoadingMore"} onClick={() => loadMore(30)} className="cursor-pointer">
          {status === "LoadingMore" && <Spinner />}Load more
        </Button>
      )}
    </div>
  );
}

function SetUpEmpty({ locationId, canManage }: { locationId: Id<"locations">; canManage: boolean }) {
  const setUp = useMutation(api.complianceChecklist.setUpDefaults);
  const [busy, setBusy] = useState(false);
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon"><ClipboardList /></EmptyMedia>
        <EmptyTitle>No checklist yet</EmptyTitle>
        <EmptyDescription>
          {canManage ? "Start with the 24 standard Utah R432-270 checks, then adjust them for this community." : "An administrator needs to set up this community's checklist."}
        </EmptyDescription>
      </EmptyHeader>
      {canManage && (
        <EmptyContent>
          <Button
            size="sm" disabled={busy} className="cursor-pointer"
            onClick={async () => {
              setBusy(true);
              try { await setUp({ locationId }); toast.success("Checklist set up"); } catch (err) { toast.error(errorText(err, "Couldn't set up the checklist.")); }
              setBusy(false);
            }}
          >
            {busy && <Spinner />}Set up Utah checklist
          </Button>
        </EmptyContent>
      )}
    </Empty>
  );
}

/** Recurring Utah compliance checks, signed off each day, week, month, quarter, half-year and year. */
export default function ChecklistTab() {
  const { me, homeId, choose } = useHomeCommunity();
  const [clock] = useState(() => ({ today: format(new Date(), "yyyy-MM-dd"), tz: new Date().getTimezoneOffset() }));
  const [view, setView] = useState<"checklist" | "history">("checklist");
  const [showOff, setShowOff] = useState(false);
  const [signing, setSigning] = useState<SignOffTarget | null>(null);
  const [editing, setEditing] = useState<Doc<"compliance_items"> | "new" | null>(null);
  const data = useQuery(api.complianceChecklist.list, {
    locationId: homeId, today: clock.today, tzOffsetMinutes: clock.tz, includeInactive: showOff,
  });

  if (data === undefined) {
    return <div className="space-y-3">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}</div>;
  }
  if (data === null) return <p className="text-sm text-muted-foreground">The checklist is available to staff with an assigned role.</p>;
  const { locationId, canManage, items } = data;

  const active = items.filter((r) => r.item.isActive);
  const done = active.filter((r) => r.signoff).length;
  const overdue = active.filter((r) => r.status === "overdue").length;
  const missed = active.filter((r) => r.previous.missed).length;
  const exceptions = active.filter((r) => r.status === "exception").length;
  const byCadence = (c: Cadence) => items.filter((r) => r.item.cadence === c);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border bg-muted/40 p-0.5">
          {(["checklist", "history"] as const).map((v) => (
            <button
              key={v} type="button" onClick={() => setView(v)}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer",
                view === v ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {v === "checklist" ? "This period" : "History"}
            </button>
          ))}
        </div>
        <div className="flex-1" />
        {canManage && view === "checklist" && items.length > 0 && (
          <>
            <label className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
              <Switch checked={showOff} onCheckedChange={setShowOff} />Show turned-off
            </label>
            {locationId && (
              <Button size="sm" onClick={() => setEditing("new")} className="cursor-pointer"><Plus className="w-4 h-4" />Add item</Button>
            )}
          </>
        )}
        <CommunityPicker value={locationId} onChange={choose} />
      </div>

      {!locationId ? (
        <p className="text-sm text-muted-foreground">Pick a community to see its checklist.</p>
      ) : view === "history" ? (
        <HistoryList locationId={locationId} />
      ) : items.length === 0 && !showOff ? (
        <SetUpEmpty locationId={locationId} canManage={canManage} />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-xl border bg-card p-4 sm:col-span-2">
              <div className="flex items-baseline justify-between">
                <p className="text-sm text-muted-foreground">Signed off this period</p>
                <p className="text-lg font-semibold tabular-nums">{done}/{active.length}</p>
              </div>
              <Progress value={active.length ? (done / active.length) * 100 : 0} className="mt-2 h-2" />
            </div>
            <div className="rounded-xl border bg-card p-4">
              <p className="text-sm text-muted-foreground">Overdue or missed</p>
              <p className={cn("text-lg font-semibold tabular-nums", overdue + missed > 0 && "text-red-700")}>{overdue + missed}</p>
            </div>
            <div className="rounded-xl border bg-card p-4">
              <p className="text-sm text-muted-foreground">Exceptions</p>
              <p className={cn("text-lg font-semibold tabular-nums", exceptions > 0 && "text-amber-700")}>{exceptions}</p>
            </div>
          </div>

          {CADENCES.map((c) => {
            const rows = byCadence(c);
            if (rows.length === 0) return null;
            const groupDone = rows.filter((r) => r.item.isActive && r.signoff).length;
            const groupActive = rows.filter((r) => r.item.isActive).length;
            return (
              <section key={c} className="space-y-2">
                <div className="flex items-baseline justify-between gap-2 px-1">
                  <h3 className="font-semibold">
                    {CADENCE_LABELS[c]} <span className="font-normal text-muted-foreground">· {rows[0].period.label}</span>
                  </h3>
                  <span className="text-sm tabular-nums text-muted-foreground">{groupDone}/{groupActive}</span>
                </div>
                <div className="divide-y overflow-hidden rounded-xl border bg-card">
                  {rows.map((r) => (
                    <ChecklistRow key={r.item._id} row={r} meId={me?._id} canManage={canManage} onSign={setSigning} onEdit={setEditing} />
                  ))}
                </div>
              </section>
            );
          })}
        </>
      )}

      {signing && <SignOffDialog target={signing} today={clock.today} onClose={() => setSigning(null)} />}
      {editing && locationId && (
        <ItemDialog item={editing === "new" ? null : editing} locationId={locationId} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}
