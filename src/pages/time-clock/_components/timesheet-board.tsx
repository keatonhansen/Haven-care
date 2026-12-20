import { useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, ChevronDown, Download, FileText, Plus, Undo2, Users } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { PunchRow, TimesheetRow } from "@/convex/timeClock.ts";
import { NEAR_OVERTIME_MINUTES, breakMinutes, formatMinutes } from "@/convex/timeClockLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { cn } from "@/lib/utils.ts";
import PunchDialog from "./punch-dialog.tsx";
import { dayLabel, errorText, exceptionLabel, isBlocking, timeOf } from "../_lib/format.ts";
import { exportPayrollCSV, exportPayrollPDF, exportPunchDetailCSV } from "../_lib/export.ts";

type Editing =
  | { mode: "edit"; punch: PunchRow; staffName: string }
  | { mode: "add"; userId: Id<"users">; staffName: string };

type Props = {
  rows: TimesheetRow[];
  period: { start: string; end: string };
  locationName: string;
  preparedBy: string;
  selfId: Id<"users">;
  isCorporate: boolean;
};

function StaffTimesheet({ row, expanded, onToggle, selected, onSelect, canSelect, onEdit, onAdd, onReopen }: {
  row: TimesheetRow; expanded: boolean; onToggle: () => void; selected: boolean; onSelect: (v: boolean) => void;
  canSelect: boolean; onEdit: (p: PunchRow) => void; onAdd: () => void; onReopen: () => void;
}) {
  const blocking = row.exceptions.some(isBlocking);
  const maxWeek = Math.max(...row.totals.weeks.map((w) => w.minutes));
  return (
    <div className="border-b last:border-0">
      <div className="flex items-center gap-3 px-4 py-3">
        <Checkbox
          checked={selected}
          onCheckedChange={(v) => onSelect(v === true)}
          disabled={!canSelect}
          aria-label={`Select ${row.name}`}
          className="cursor-pointer"
        />
        <button type="button" onClick={onToggle} className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="font-medium truncate">{row.name}</p>
              {row.clockedIn && <Badge className="text-xs bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400">On the clock</Badge>}
              {row.approval && <Badge className="text-xs bg-primary/10 text-primary">Approved</Badge>}
            </div>
            <p className="text-xs text-muted-foreground truncate pt-0.5">
              {row.title ?? (row.role ? row.role.replace(/_/g, " ") : "Staff")}
              {row.scheduledMinutes > 0 ? ` · ${formatMinutes(row.scheduledMinutes)} scheduled` : ""}
            </p>
            {row.exceptions.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-1.5">
                {row.exceptions.slice(0, 3).map((e, i) => (
                  <Badge key={i} variant="secondary" className={cn("text-xs font-normal", isBlocking(e) && "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400")}>
                    {exceptionLabel(e)}
                  </Badge>
                ))}
                {row.exceptions.length > 3 && <Badge variant="secondary" className="text-xs font-normal">+{row.exceptions.length - 3} more</Badge>}
              </div>
            )}
          </div>
          <div className="text-right shrink-0">
            <p className="text-lg font-semibold tabular-nums leading-none">{formatMinutes(row.totals.total)}</p>
            <p className={cn("text-xs pt-1",
              row.totals.overtime > 0 ? "text-red-700 dark:text-red-400 font-medium"
                : maxWeek >= NEAR_OVERTIME_MINUTES ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
              {row.totals.overtime > 0 ? `${formatMinutes(row.totals.overtime)} overtime` : maxWeek >= NEAR_OVERTIME_MINUTES ? "Near overtime" : "No overtime"}
              {row.totals.noc > 0 ? ` · ${formatMinutes(row.totals.noc)} NOC` : ""}
            </p>
          </div>
          <ChevronDown className={cn("w-4 h-4 text-muted-foreground transition-transform shrink-0", expanded && "rotate-180")} />
        </button>
      </div>
      {expanded && (
        <div className="px-4 pb-4 pl-11 space-y-2">
          <div className="grid grid-cols-2 gap-2 text-xs">
            {row.totals.weeks.map((w, i) => (
              <div key={w.weekStart} className="rounded-lg bg-muted px-3 py-2">
                <p className="text-muted-foreground">Week {i + 1}</p>
                <p className="font-semibold text-sm tabular-nums">{formatMinutes(w.minutes)}{w.overtime > 0 ? ` (${formatMinutes(w.overtime)} OT)` : ""}</p>
              </div>
            ))}
          </div>
          <div className="rounded-lg border divide-y">
            {row.punches.length === 0 && <p className="px-3 py-3 text-sm text-muted-foreground">No punches this period.</p>}
            {row.punches.map((p) => (
              <button key={p._id} type="button" onClick={() => onEdit(p)} className="w-full flex items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-muted/50 cursor-pointer">
                <span className="w-24 shrink-0 font-medium">{dayLabel(p.workDate)}</span>
                <span className="flex-1 min-w-0 truncate text-muted-foreground">
                  {timeOf(p.clockInAt)} – {p.clockOutAt ? timeOf(p.clockOutAt) : "open"}
                  {breakMinutes(p, Date.now()) > 0 ? ` · ${breakMinutes(p, Date.now())}m break` : ""}
                  {p.lateMinutes > 0 ? ` · ${p.lateMinutes}m late` : ""}
                  {p.nocMinutes > 0 ? ` · ${formatMinutes(p.nocMinutes)} NOC` : ""}
                  {p.editReason ? ` · Edited: ${p.editReason}` : ""}
                </span>
                <span className="font-semibold tabular-nums">{formatMinutes(p.minutes)}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={onAdd} className="cursor-pointer"><Plus className="w-4 h-4" />Add missed punch</Button>
            {row.approval && <Button size="sm" variant="ghost" onClick={onReopen} className="cursor-pointer"><Undo2 className="w-4 h-4" />Reopen timesheet</Button>}
          </div>
          {blocking && <p className="text-xs text-red-700 dark:text-red-400">Fix the missed clock-out before approving.</p>}
          {row.approval && <p className="text-xs text-muted-foreground">Approved by {row.approval.approvedByName} on {new Date(row.approval.approvedAt).toLocaleString()}</p>}
        </div>
      )}
    </div>
  );
}

/** Manager review: every staff member's hours, exceptions and approval for one pay period. */
export default function TimesheetBoard({ rows, period, locationName, preparedBy, selfId, isCorporate }: Props) {
  const approve = useMutation(api.timeClock.approve);
  const unapprove = useMutation(api.timeClock.unapprove);
  const [expanded, setExpanded] = useState<Id<"users"> | null>(null);
  const [selected, setSelected] = useState<Set<Id<"users">>>(new Set());
  const [editing, setEditing] = useState<Editing | null>(null);
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [busy, setBusy] = useState(false);

  const canApprove = (r: TimesheetRow) => !r.approval && !r.clockedIn && !r.exceptions.some(isBlocking) && (isCorporate || r.userId !== selfId);
  const approvable = rows.filter(canApprove);
  const shown = onlyIssues ? rows.filter((r) => r.exceptions.length > 0 || r.totals.overtime > 0) : rows;
  const stats = useMemo(() => ({
    total: rows.reduce((s, r) => s + r.totals.total, 0),
    overtime: rows.reduce((s, r) => s + r.totals.overtime, 0),
    noc: rows.reduce((s, r) => s + r.totals.noc, 0),
    issues: rows.reduce((s, r) => s + r.exceptions.length, 0),
    approved: rows.filter((r) => r.approval).length,
  }), [rows]);

  const toggle = (id: Id<"users">, on: boolean) => setSelected((s) => {
    const next = new Set(s);
    if (on) next.add(id); else next.delete(id);
    return next;
  });

  const approveSelected = async () => {
    const ids = [...selected].filter((id) => approvable.some((r) => r.userId === id));
    if (ids.length === 0) return toast.error("Select timesheets that are ready to approve");
    setBusy(true);
    try {
      const r = await approve({ userIds: ids, periodStart: period.start });
      toast.success(`Approved ${r.approved} timesheet${r.approved === 1 ? "" : "s"}${r.skipped ? `, ${r.skipped} skipped` : ""}`);
      setSelected(new Set());
    } catch (err) {
      toast.error(errorText(err, "Couldn't approve"));
    } finally {
      setBusy(false);
    }
  };

  const reopen = async (userId: Id<"users">) => {
    try {
      await unapprove({ userId, periodStart: period.start });
      toast.success("Timesheet reopened");
    } catch (err) {
      toast.error(errorText(err, "Couldn't reopen"));
    }
  };

  if (rows.length === 0) {
    return (
      <Empty className="border rounded-xl">
        <EmptyHeader>
          <EmptyMedia variant="icon"><Users /></EmptyMedia>
          <EmptyTitle>No time or shifts this pay period</EmptyTitle>
          <EmptyDescription>Timesheets fill in as staff clock in, and scheduled shifts show here too.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { label: "Total hours", value: formatMinutes(stats.total) },
          { label: "Overtime", value: formatMinutes(stats.overtime), warn: stats.overtime > 0 },
          { label: "NOC differential", value: formatMinutes(stats.noc) },
          { label: "Exceptions", value: String(stats.issues), warn: stats.issues > 0 },
          { label: "Approved", value: `${stats.approved} of ${rows.length}` },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border bg-card px-4 py-3">
            <p className={cn("text-xl font-bold tabular-nums", s.warn && "text-amber-700 dark:text-amber-400")}>{s.value}</p>
            <p className="text-xs text-muted-foreground">{s.label}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant={onlyIssues ? "default" : "secondary"} onClick={() => setOnlyIssues((v) => !v)} className="cursor-pointer">
          <AlertTriangle className="w-4 h-4" />Needs attention
        </Button>
        <div className="flex-1" />
        <Button variant="secondary" onClick={() => exportPayrollCSV(rows, locationName, period)} className="cursor-pointer"><Download className="w-4 h-4" />Payroll CSV</Button>
        <Button variant="secondary" onClick={() => exportPunchDetailCSV(rows, locationName, period)} className="cursor-pointer"><Download className="w-4 h-4" />All punches</Button>
        <Button variant="secondary" onClick={() => exportPayrollPDF(rows, locationName, period, preparedBy)} className="cursor-pointer"><FileText className="w-4 h-4" />PDF</Button>
      </div>

      <div className="rounded-xl border bg-card">
        <div className="flex items-center gap-3 px-4 py-2.5 border-b bg-muted/40 text-sm">
          <Checkbox
            checked={approvable.length > 0 && approvable.every((r) => selected.has(r.userId))}
            onCheckedChange={(v) => setSelected(v === true ? new Set(approvable.map((r) => r.userId)) : new Set())}
            disabled={approvable.length === 0}
            aria-label="Select all ready timesheets"
            className="cursor-pointer"
          />
          <span className="flex-1 text-muted-foreground">{approvable.length} ready to approve</span>
          <Button size="sm" onClick={approveSelected} disabled={busy || selected.size === 0} className="cursor-pointer">
            {busy ? <Spinner /> : <CheckCircle2 className="w-4 h-4" />}Approve{selected.size > 0 ? ` ${selected.size}` : ""}
          </Button>
        </div>
        {shown.map((row) => (
          <StaffTimesheet
            key={row.userId}
            row={row}
            expanded={expanded === row.userId}
            onToggle={() => setExpanded((e) => (e === row.userId ? null : row.userId))}
            selected={selected.has(row.userId)}
            onSelect={(v) => toggle(row.userId, v)}
            canSelect={canApprove(row)}
            onEdit={(punch) => setEditing({ mode: "edit", punch, staffName: row.name })}
            onAdd={() => setEditing({ mode: "add", userId: row.userId, staffName: row.name })}
            onReopen={() => reopen(row.userId)}
          />
        ))}
        {shown.length === 0 && <p className="px-4 py-6 text-center text-sm text-muted-foreground">No exceptions or overtime this period.</p>}
      </div>

      {editing && <PunchDialog {...editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
