// RaiseTracker — Employee Raise Eligibility & Rewards
// Admin: full CRUD. Employee: PIN login to view their own status.

import { useState, useMemo, useEffect } from "react";
import { useQuery, useMutation, useConvex } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id, Doc } from "@/convex/_generated/dataModel.d.ts";
import { Authenticated, Unauthenticated } from "convex/react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { toast } from "sonner";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { cn } from "@/lib/utils.ts";
import { plural } from "@/lib/plural.ts";
import {
  Trophy, Star, Plus, Trash2, ChevronLeft, CheckCircle2,
  AlertTriangle, Clock, Users, Settings, LayoutDashboard,
  Gift, ListChecks, LogOut, Shield, TrendingUp, Eye, EyeOff,
} from "lucide-react";
import { format } from "date-fns";
import { REQUIREMENTS, CAT_LABELS } from "@/lib/raise-tracker-config.ts";

// ── Types ─────────────────────────────────────────────────────────────────────

type RaiseEmployee = Doc<"raise_employees">;
type RaiseProgress = Doc<"raise_progress">;
type RaiseTask = Doc<"raise_tasks">;
type RaisePrize = Doc<"raise_prizes">;
type RaiseHistory = Doc<"raise_history">;
type ProgressStatus = "complete" | "pending" | "incomplete" | "na";

// ── Constants ─────────────────────────────────────────────────────────────────

const TASK_CATS = ["teamwork", "leadership", "attendance", "initiative", "other"] as const;
const TASK_CAT_COLORS: Record<string, string> = {
  teamwork: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300",
  leadership: "bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-300",
  attendance: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300",
  initiative: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
  other: "bg-muted text-muted-foreground",
};

const STATUS_CFG: Record<ProgressStatus, { label: string; color: string; icon: string }> = {
  complete:   { label: "Complete",   color: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400",   icon: "✓" },
  pending:    { label: "Pending",    color: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400",   icon: "⏳" },
  incomplete: { label: "Incomplete", color: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400",           icon: "✗" },
  na:         { label: "N/A",        color: "bg-muted text-muted-foreground",                                          icon: "—" },
};

function currentMonth(): string {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}`;
}
function fmtMonth(m: string): string {
  const [y, mo] = m.split("-");
  return `${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][parseInt(mo) - 1]} ${y}`;
}
function expiryState(d?: string): "expired" | "soon" | "ok" | "none" {
  if (!d) return "none";
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const exp = new Date(d); exp.setHours(0, 0, 0, 0);
  const diff = Math.ceil((exp.getTime() - today.getTime()) / 86400000);
  return diff < 0 ? "expired" : diff <= 30 ? "soon" : "ok";
}

function calcPoints(
  progress: RaiseProgress[],
  completedTasks: { taskId: string }[],
  tasks: RaiseTask[],
): number {
  let pts = 0;
  const progressMap = Object.fromEntries(progress.map((p) => [p.requirementId, p]));
  for (const req of REQUIREMENTS) {
    const p = progressMap[req.id];
    if (p?.status === "complete" && expiryState(p.expiryDate) !== "expired") {
      pts += req.points;
    }
  }
  const doneTaskIds = new Set(completedTasks.map((t) => t.taskId));
  for (const task of tasks) {
    if (task.active && doneTaskIds.has(task._id)) pts += task.points;
  }
  return pts;
}

function calcEligibility(progress: RaiseProgress[]): { pct: number; met: number; total: number; eligible: boolean } {
  const required = REQUIREMENTS.filter((r) => r.required);
  const progressMap = Object.fromEntries(progress.map((p) => [p.requirementId, p]));
  const met = required.filter((r) => {
    const p = progressMap[r.id];
    return p?.status === "complete" && expiryState(p.expiryDate) !== "expired";
  });
  const pct = required.length === 0 ? 100 : Math.round((met.length / required.length) * 100);
  return { pct, met: met.length, total: required.length, eligible: pct === 100 };
}

// ── Shared UI ─────────────────────────────────────────────────────────────────

function EligRing({ pct, eligible, size = 88 }: { pct: number; eligible: boolean; size?: number }) {
  const r = size * 0.41;
  const c = 2 * Math.PI * r;
  const d = (pct / 100) * c;
  const col = eligible ? "#16a34a" : pct >= 60 ? "#d97706" : "#dc2626";
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth="6" className="text-muted/30" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={col} strokeWidth="6"
          strokeDasharray={`${d} ${c}`} strokeLinecap="round" />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="text-base font-bold tabular-nums" style={{ color: col }}>{pct}%</span>
      </div>
    </div>
  );
}

function PtsBadge({ pts, large }: { pts: number; large?: boolean }) {
  return (
    <span className={cn(
      "inline-flex items-center gap-1 font-bold rounded-lg bg-gradient-to-r from-amber-400 to-red-500 text-white shadow",
      large ? "text-lg px-4 py-2" : "text-xs px-2.5 py-1"
    )}>
      <Star className={cn("shrink-0", large ? "w-5 h-5" : "w-3 h-3")} fill="currentColor" />
      {pts.toLocaleString()} pts
    </span>
  );
}

function StatusBadge({ status }: { status: ProgressStatus }) {
  const cfg = STATUS_CFG[status];
  return (
    <span className={cn("inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border", cfg.color)}>
      {cfg.icon} {cfg.label}
    </span>
  );
}

function ExpiryTag({ date }: { date?: string }) {
  if (!date) return null;
  const state = expiryState(date);
  if (state === "none") return null;
  const fmt = format(new Date(date), "MMM d, yyyy");
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const exp = new Date(date); exp.setHours(0, 0, 0, 0);
  const diff = Math.ceil((exp.getTime() - today.getTime()) / 86400000);
  if (state === "expired")
    return <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400 border border-red-200 dark:border-red-800">⚠ Expired {fmt}</span>;
  if (state === "soon")
    return <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 border border-amber-200 dark:border-amber-800">⏰ Exp {fmt} · {diff}d</span>;
  return <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded bg-green-50 text-green-700 dark:bg-green-900/20 dark:text-green-400 border border-green-200 dark:border-green-800">📅 {fmt}</span>;
}

// ── Employee PIN Login screen ─────────────────────────────────────────────────

function EmployeePinLogin({
  employees,
  onLogin,
  onBack,
}: {
  employees: RaiseEmployee[];
  onLogin: (id: Id<"raise_employees">) => void;
  onBack: () => void;
}) {
  const convex = useConvex();
  const [empId, setEmpId] = useState<string>("");
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);

  const handleLogin = async () => {
    if (!empId) { setErr("Please select your name."); return; }
    setLoading(true);
    setErr("");
    try {
      const result = await convex.query(api.raiseTracker.authenticateEmployee, {
        employeeId: empId as Id<"raise_employees">,
        pin,
      });
      if (result) {
        onLogin(result);
      } else {
        setErr("Incorrect PIN. Please try again.");
        setPin("");
      }
    } catch {
      setErr("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-sm mx-auto py-10 px-4 space-y-6">
      <div className="text-center">
        <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-amber-400 to-red-500 flex items-center justify-center mx-auto mb-4 shadow-lg">
          <Trophy className="w-8 h-8 text-white" />
        </div>
        <h2 className="text-xl font-bold">Employee Login</h2>
        <p className="text-sm text-muted-foreground">View your raise eligibility & points</p>
      </div>

      <Card>
        <CardContent className="p-5 space-y-4">
          <div className="space-y-1.5">
            <Label>Your Name</Label>
            <Select value={empId} onValueChange={setEmpId}>
              <SelectTrigger><SelectValue placeholder="Select your name..." /></SelectTrigger>
              <SelectContent>
                {employees.map((e) => (
                  <SelectItem key={e._id} value={e._id}>{e.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>PIN</Label>
            <div className="relative">
              <Input
                type={showPin ? "text" : "password"}
                maxLength={6}
                placeholder="••••"
                value={pin}
                onChange={(e) => { setPin(e.target.value); setErr(""); }}
                onKeyDown={(e) => e.key === "Enter" && handleLogin()}
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPin((s) => !s)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
          {err && <p className="text-xs text-destructive font-medium">{err}</p>}
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onBack} className="flex-1">← Back</Button>
            <Button onClick={handleLogin} disabled={loading} className="flex-2">
              {loading ? "Checking..." : "Sign In"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

// ── Mode chooser ──────────────────────────────────────────────────────────────

type Session =
  | { type: "admin" }
  | { type: "employee"; employeeId: Id<"raise_employees"> };

function ModeChooser({ employees, onSession }: { employees: RaiseEmployee[]; onSession: (s: Session) => void }) {
  const [mode, setMode] = useState<"choose" | "employee">("choose");

  if (mode === "employee") {
    return (
      <EmployeePinLogin
        employees={employees}
        onLogin={(id) => onSession({ type: "employee", employeeId: id })}
        onBack={() => setMode("choose")}
      />
    );
  }

  return (
    <div className="max-w-sm mx-auto py-10 px-4 space-y-6">
      <div className="text-center">
        <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-amber-400 to-red-500 flex items-center justify-center mx-auto mb-4 shadow-lg">
          <Trophy className="w-8 h-8 text-white" />
        </div>
        <h1 className="text-2xl font-extrabold">RaiseTracker</h1>
        <p className="text-sm text-muted-foreground mt-1">Eligibility · Rewards · Leaderboard</p>
      </div>
      <div className="flex flex-col gap-3">
        <Button size="lg" onClick={() => onSession({ type: "admin" })} className="w-full gap-2">
          <Shield className="w-4 h-4" /> Admin / Manager View
        </Button>
        <Button size="lg" variant="secondary" onClick={() => setMode("employee")} className="w-full gap-2" disabled={employees.length === 0}>
          <Star className="w-4 h-4" /> Employee Login
        </Button>
        {employees.length === 0 && <p className="text-xs text-muted-foreground text-center">No employees added yet. An admin must add employees first.</p>}
      </div>
    </div>
  );
}

// ── Employee self-service view ────────────────────────────────────────────────

function EmployeeView({ employeeId, onLogout }: { employeeId: Id<"raise_employees">; onLogout: () => void }) {
  const [tab, setTab] = useState<"status" | "tasks" | "leaderboard">("status");

  const detail = useQuery(api.raiseTracker.getEmployeeDetail, { employeeId });
  const allEmployees = useQuery(api.raiseTracker.listEmployees);
  const tasks = useQuery(api.raiseTracker.listTasks);
  const prizes = useQuery(api.raiseTracker.listPrizes);

  // For leaderboard, need all progress + completed tasks for all employees
  const allDetails = useMemo(() => {
    // We'll pass leaderboard data from a separate query join on the leaderboard tab
    return null;
  }, []);
  void allDetails;

  if (!detail || !tasks || !prizes || !allEmployees) {
    return <div className="p-8 space-y-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}</div>;
  }

  const { employee, progress, completedTasks, history } = detail;
  const pts = calcPoints(progress, completedTasks, tasks);
  const { pct, met, total, eligible } = calcEligibility(progress);
  const activeTasks = tasks.filter((t) => t.active);
  const doneTaskIds = new Set(completedTasks.map((t) => t.taskId));
  const doneCount = activeTasks.filter((t) => doneTaskIds.has(t._id)).length;

  type Alert = { req: (typeof REQUIREMENTS)[number]; type: "expired" | "soon"; expiryDate: string | undefined };
  const alerts: Alert[] = [];
  for (const req of REQUIREMENTS) {
    const p = progress.find((pr) => pr.requirementId === req.id);
    if (!p) continue;
    if (p.status === "complete" && expiryState(p.expiryDate) === "expired") alerts.push({ req, type: "expired", expiryDate: p.expiryDate });
    else if (p.status === "complete" && expiryState(p.expiryDate) === "soon") alerts.push({ req, type: "soon", expiryDate: p.expiryDate });
  }

  // Simple leaderboard: we only have this employee's pts; show what we can
  const progressMap = Object.fromEntries(progress.map((p) => [p.requirementId, p]));

  const TABS = [
    { id: "status" as const, label: "My Status", icon: LayoutDashboard },
    { id: "tasks" as const, label: "Tasks", icon: ListChecks },
    { id: "leaderboard" as const, label: "Leaderboard", icon: Trophy },
  ];

  return (
    <div className="max-w-2xl mx-auto p-4 space-y-5">
      {/* Header */}
      <div className="rounded-2xl bg-gradient-to-br from-slate-800 to-indigo-900 text-white p-5">
        <div className="flex justify-between items-start mb-4">
          <div>
            <p className="text-xs text-slate-600 uppercase tracking-widest mb-1">Employee Portal</p>
            <h1 className="text-xl font-extrabold flex items-center gap-2"><Trophy className="w-5 h-5 text-amber-700" /> RaiseTracker</h1>
          </div>
          <Button size="sm" variant="ghost" className="text-slate-600 hover:text-white gap-1" onClick={onLogout}>
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </Button>
        </div>
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: "Your Points", content: <PtsBadge pts={pts} large /> },
            { label: "Tasks Done", content: <p className="text-2xl font-extrabold">{doneCount}/{activeTasks.length}</p> },
            { label: "History Months", content: <p className="text-2xl font-extrabold">{history.length}</p> },
          ].map((s, i) => (
            <div key={i} className="bg-white/10 rounded-xl p-3 border border-white/10">
              <p className="text-xs text-slate-600 mb-1.5">{s.label}</p>
              {s.content}
            </div>
          ))}
        </div>
      </div>

      {/* Tab bar */}
      <div className="flex border-b">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={cn(
              "flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors cursor-pointer",
              tab === id ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            <Icon className="w-3.5 h-3.5" /> {label}
          </button>
        ))}
      </div>

      {/* Status tab */}
      {tab === "status" && (
        <div className="space-y-4">
          {/* Eligibility card */}
          <Card>
            <CardContent className="p-5 flex items-center gap-5 flex-wrap">
              <EligRing pct={pct} eligible={eligible} size={88} />
              <div className="flex-1">
                <h2 className="text-lg font-bold">{employee.name}</h2>
                <p className="text-sm text-muted-foreground mb-2">{employee.role}</p>
                <div className="flex flex-wrap gap-2 items-center">
                  <span className={cn("text-xs font-bold px-3 py-1 rounded-full border", eligible ? "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400 border-green-300" : "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400 border-red-300")}>
                    {eligible ? "✓ Raise Eligible" : "✗ Not Yet Eligible"}
                  </span>
                  <span className="text-xs text-muted-foreground">{met}/{total} required complete</span>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Alerts */}
          {alerts.map((a, i) => (
            <div key={i} className={cn("rounded-xl border p-3 flex gap-2.5 text-sm", a.type === "expired" ? "bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-800 text-red-700 dark:text-red-400" : "bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-400")}>
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div><strong>{a.req.label}</strong> — {a.type === "expired" ? `Expired ${format(new Date(a.expiryDate!), "MMM d, yyyy")}. Must be renewed for raise eligibility.` : `Expiring ${format(new Date(a.expiryDate!), "MMM d, yyyy")}. Renew soon!`}</div>
            </div>
          ))}

          {/* Manager note */}
          {employee.notes && (
            <div className="rounded-xl border bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800 p-4 text-sm text-amber-800 dark:text-amber-300">
              <strong>Manager Note:</strong> {employee.notes}
            </div>
          )}

          {/* Points breakdown by category */}
          {(["credentials", "training", "core_comp"] as const).map((cat) => (
            <Card key={cat}>
              <CardHeader className="pb-2 pt-4 px-4">
                <CardTitle className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{CAT_LABELS[cat]}</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                {REQUIREMENTS.filter((r) => r.category === cat).map((req, i, arr) => {
                  const p = progressMap[req.id];
                  const expired = p?.status === "complete" && expiryState(p.expiryDate) === "expired";
                  const earned = p?.status === "complete" && !expired;
                  return (
                    <div key={req.id} className={cn("flex items-center justify-between gap-3 px-4 py-2.5", i < arr.length - 1 && "border-b", expired && "bg-red-50/50 dark:bg-red-950/10")}>
                      <div className="flex items-start gap-2.5 flex-1 min-w-0">
                        <StatusBadge status={expired ? "incomplete" : (p?.status ?? "incomplete")} />
                        <div className="min-w-0">
                          <p className="text-sm font-medium leading-tight">{req.label}</p>
                          {p?.expiryDate && <div className="mt-0.5"><ExpiryTag date={p.expiryDate} /></div>}
                        </div>
                      </div>
                      <span className={cn("text-xs font-bold tabular-nums whitespace-nowrap", earned ? "text-amber-700" : "text-muted-foreground")}>
                        {earned ? "★" : "○"} {req.points} pts
                      </span>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Tasks tab */}
      {tab === "tasks" && (
        <div className="space-y-4">
          <div className="rounded-xl border bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800 p-4 flex justify-between items-center flex-wrap gap-3">
            <div>
              <h3 className="font-bold text-amber-900 dark:text-amber-300">Bonus Tasks</h3>
              <p className="text-xs text-amber-700 dark:text-amber-400">Complete tasks to earn extra points — ask a manager to mark them complete.</p>
            </div>
            <div className="text-right text-sm font-semibold text-amber-700 dark:text-amber-400">
              {doneCount} done · {activeTasks.reduce((a, t) => doneTaskIds.has(t._id) ? a + t.points : a, 0)} pts earned
            </div>
          </div>
          <div className="space-y-2">
            {activeTasks.map((task) => {
              const done = doneTaskIds.has(task._id);
              return (
                <div key={task._id} className={cn("rounded-xl border p-4 flex items-center gap-3 flex-wrap", done && "bg-green-50/50 dark:bg-green-950/10 border-green-200 dark:border-green-800")}>
                  <div className="flex items-center gap-3 flex-1">
                    <div className={cn("w-9 h-9 rounded-xl flex items-center justify-center shrink-0", done ? "bg-green-100 dark:bg-green-900/30" : "bg-muted")}>
                      {done ? <CheckCircle2 className="w-5 h-5 text-green-700" /> : <ListChecks className="w-4 h-4 text-muted-foreground" />}
                    </div>
                    <div>
                      <p className={cn("text-sm font-medium", done && "line-through text-muted-foreground")}>{task.title}</p>
                      <span className={cn("text-[10px] font-bold px-1.5 py-0.5 rounded", TASK_CAT_COLORS[task.category] ?? TASK_CAT_COLORS.other)}>{task.category}</span>
                    </div>
                  </div>
                  <span className={cn("text-sm font-bold tabular-nums", done ? "text-green-700" : "text-amber-700")}>★ {task.points} pts</span>
                  {done && <span className="text-xs text-green-700 font-semibold">✓ Complete</span>}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Leaderboard tab (limited: just history for this employee + prizes) */}
      {tab === "leaderboard" && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-gradient-to-br from-indigo-900 to-slate-800 text-white p-5 text-center">
            <Trophy className="w-8 h-8 text-amber-700 mx-auto mb-2" />
            <h2 className="text-lg font-extrabold">{fmtMonth(currentMonth())} Leaderboard</h2>
            <p className="text-xs text-indigo-600 mt-1">Top scorer wins a prize at month end!</p>
            <div className="flex flex-wrap justify-center gap-2 mt-3">
              {prizes.filter((p) => p.active).map((p) => (
                <span key={p._id} className="bg-white/10 border border-white/20 rounded-lg px-3 py-1 text-xs font-semibold">
                  {p.icon} {p.title}
                </span>
              ))}
            </div>
          </div>

          {history.length > 0 && (
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Your Points History</CardTitle></CardHeader>
              <CardContent className="p-0">
                {[...history].sort((a, b) => b.month.localeCompare(a.month)).map((h, i, arr) => (
                  <div key={h._id} className={cn("flex justify-between items-center px-4 py-3", i < arr.length - 1 && "border-b")}>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm">{fmtMonth(h.month)}</span>
                      {h.winner && <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400 text-[10px]">🏆 Winner!</Badge>}
                    </div>
                    <PtsBadge pts={h.points} />
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {history.length === 0 && (
            <div className="rounded-xl border bg-muted/20 p-6 text-center">
              <p className="text-sm text-muted-foreground">No history yet. Your points will be recorded at month end when a winner is declared.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Admin — Employee Detail ───────────────────────────────────────────────────

function AdminEmployeeDetail({
  employee,
  tasks,
  onBack,
}: {
  employee: RaiseEmployee;
  tasks: RaiseTask[];
  onBack: () => void;
}) {
  const detail = useQuery(api.raiseTracker.getEmployeeDetail, { employeeId: employee._id });
  const upsertProgress = useMutation(api.raiseTracker.upsertProgress);
  const setTaskDone = useMutation(api.raiseTracker.setTaskComplete);
  const updateEmployee = useMutation(api.raiseTracker.updateEmployee);
  const removeEmployee = useMutation(api.raiseTracker.removeEmployee);
  const { confirm, ConfirmDialog } = useConfirm();

  const [notes, setNotes] = useState(employee.notes ?? "");
  const [notesChanged, setNotesChanged] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!detail) return <div className="p-8 space-y-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>;

  const { progress, completedTasks } = detail;
  const pts = calcPoints(progress, completedTasks, tasks);
  const { pct, met, total, eligible } = calcEligibility(progress);
  const progressMap = Object.fromEntries(progress.map((p) => [p.requirementId, p]));
  const doneTaskIds = new Set(completedTasks.map((t) => t.taskId));
  const activeTasks = tasks.filter((t) => t.active);

  const handleProgressChange = async (reqId: string, field: "status" | "expiryDate", value: string) => {
    const existing = progressMap[reqId];
    await upsertProgress({
      employeeId: employee._id,
      requirementId: reqId,
      status: (field === "status" ? value : existing?.status ?? "incomplete") as ProgressStatus,
      expiryDate: field === "expiryDate" ? value || undefined : existing?.expiryDate,
    }).catch(() => toast.error("Failed to update"));
  };

  const handleNotesSave = async () => {
    setSaving(true);
    try { await updateEmployee({ employeeId: employee._id, notes }); toast.success("Notes saved"); setNotesChanged(false); }
    catch { toast.error("Failed to save"); }
    finally { setSaving(false); }
  };

  const handleRemove = async () => {
    const ok = await confirm({
      title: `Remove ${employee.name}?`,
      description: "This cannot be undone.",
      destructive: true,
      confirmLabel: "Remove",
    });
    if (!ok) return;
    try { await removeEmployee({ employeeId: employee._id }); onBack(); toast.success("Employee removed"); }
    catch { toast.error("Failed to remove"); }
  };

  return (
    <div className="space-y-5 max-w-3xl">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" onClick={onBack} className="gap-1"><ChevronLeft className="w-4 h-4" /> Back</Button>
      </div>

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <EligRing pct={pct} eligible={eligible} size={72} />
          <div>
            <h2 className="text-xl font-bold">{employee.name}</h2>
            <p className="text-sm text-muted-foreground">{employee.role} · Hired: {employee.hireDate ?? "N/A"}</p>
            <div className="flex items-center gap-2 mt-1.5 flex-wrap">
              <PtsBadge pts={pts} />
              <span className={cn("text-xs font-bold px-2 py-0.5 rounded-full", eligible ? "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400" : "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400")}>
                {eligible ? "✓ Eligible" : "Not Eligible"} · {met}/{total}
              </span>
            </div>
          </div>
        </div>
        <Button variant="destructive" size="sm" onClick={handleRemove} className="gap-1">
          <Trash2 className="w-3.5 h-3.5" /> Remove
        </Button>
      </div>

      {/* Notes */}
      <Card>
        <CardContent className="p-4 space-y-2">
          <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Manager Notes (visible to employee)</Label>
          <Textarea
            value={notes}
            onChange={(e) => { setNotes(e.target.value); setNotesChanged(true); }}
            placeholder="Notes visible to this employee..."
            rows={2}
          />
          {notesChanged && (
            <Button size="sm" onClick={handleNotesSave} disabled={saving}>{saving ? "Saving..." : "Save Notes"}</Button>
          )}
        </CardContent>
      </Card>

      {/* Bonus tasks */}
      <Card>
        <CardHeader className="pb-2 pt-4 px-4">
          <CardTitle className="text-sm text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
            <Star className="w-4 h-4" /> Bonus Tasks
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {activeTasks.map((task, i, arr) => {
            const done = doneTaskIds.has(task._id);
            return (
              <div key={task._id} className={cn("flex items-center gap-3 px-4 py-3", i < arr.length - 1 && "border-b", done && "bg-green-50/40 dark:bg-green-950/10")}>
                <span className={cn("text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0", TASK_CAT_COLORS[task.category] ?? TASK_CAT_COLORS.other)}>{task.category}</span>
                <p className="flex-1 text-sm">{task.title}</p>
                <span className="text-xs font-bold text-amber-700 tabular-nums">★ {task.points}</span>
                <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={done}
                    onChange={(e) => setTaskDone({ employeeId: employee._id, taskId: task._id, done: e.target.checked })
                      .catch(() => toast.error("Failed"))}
                    className="w-4 h-4 cursor-pointer"
                  />
                  {done ? "Done" : "Mark done"}
                </label>
              </div>
            );
          })}
          {activeTasks.length === 0 && <p className="px-4 py-3 text-sm text-muted-foreground italic">No active tasks. Add some in Manage Tasks.</p>}
        </CardContent>
      </Card>

      {/* Requirements by category */}
      {(["credentials", "training", "core_comp"] as const).map((cat) => (
        <Card key={cat}>
          <CardHeader className="pb-2 pt-4 px-4">
            <CardTitle className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{CAT_LABELS[cat]}</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {REQUIREMENTS.filter((r) => r.category === cat).map((req, i, arr) => {
              const p = progressMap[req.id];
              const expired = p?.status === "complete" && expiryState(p.expiryDate) === "expired";
              return (
                <div key={req.id} className={cn("px-4 py-3", i < arr.length - 1 && "border-b", expired && "bg-red-50/50 dark:bg-red-950/10")}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium">{req.label}</span>
                        {!req.required && <span className="text-[10px] text-muted-foreground font-mono">OPTIONAL</span>}
                        <span className="text-[10px] text-amber-700 font-bold">★{req.points}</span>
                      </div>
                      {p?.expiryDate && <div className="mt-1"><ExpiryTag date={p.expiryDate} /></div>}
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <Select
                        value={p?.status ?? "incomplete"}
                        onValueChange={(v) => handleProgressChange(req.id, "status", v)}
                      >
                        <SelectTrigger className="h-8 text-xs w-32"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="complete">✓ Complete</SelectItem>
                          <SelectItem value="pending">⏳ Pending</SelectItem>
                          <SelectItem value="incomplete">✗ Incomplete</SelectItem>
                          <SelectItem value="na">— N/A</SelectItem>
                        </SelectContent>
                      </Select>
                      <div className="flex items-center gap-1">
                        <span className="text-[11px] text-muted-foreground">Exp:</span>
                        <Input
                          type="date"
                          value={p?.expiryDate ?? ""}
                          onChange={(e) => handleProgressChange(req.id, "expiryDate", e.target.value)}
                          className={cn("h-8 text-xs w-36", expired && "border-red-300", expiryState(p?.expiryDate) === "soon" && "border-amber-300")}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      ))}
      {ConfirmDialog}
    </div>
  );
}

// ── Admin dashboard ───────────────────────────────────────────────────────────

type AdminView = "dashboard" | "employee" | "leaderboard" | "tasks" | "prizes" | "add";

function AdminDashboard({ onLogout }: { onLogout: () => void }) {
  const [view, setView] = useState<AdminView>("dashboard");
  const [selectedId, setSelectedId] = useState<Id<"raise_employees"> | null>(null);
  const [search, setSearch] = useState("");

  const employees = useQuery(api.raiseTracker.listEmployees);
  const tasks = useQuery(api.raiseTracker.listTasks);
  const prizes = useQuery(api.raiseTracker.listPrizes);
  const seedData = useMutation(api.raiseTracker.seedDefaultData);

  // Seed default tasks/prizes on first admin load
  const [seeded, setSeeded] = useState(false);
  useEffect(() => {
    if (!seeded && tasks !== undefined && tasks.length === 0) {
      seedData().catch(() => {});
      setSeeded(true);
    }
  }, [tasks, seeded, seedData]);

  // New employee form
  const [newEmp, setNewEmp] = useState({ name: "", role: "", pin: "", hireDate: "" });
  const [adding, setAdding] = useState(false);
  const addEmployee = useMutation(api.raiseTracker.addEmployee);

  // New task form
  const [newTask, setNewTask] = useState({ title: "", points: 20, category: "other" });
  const addTask = useMutation(api.raiseTracker.addTask);
  const updateTask = useMutation(api.raiseTracker.updateTask);
  const removeTask = useMutation(api.raiseTracker.removeTask);

  // New prize form
  const [newPrize, setNewPrize] = useState({ title: "", icon: "🎁", description: "" });
  const addPrize = useMutation(api.raiseTracker.addPrize);
  const updatePrize = useMutation(api.raiseTracker.updatePrize);
  const removePrize = useMutation(api.raiseTracker.removePrize);

  const declareWinner = useMutation(api.raiseTracker.declareWinner);

  // We need per-employee progress for points. Load all progress summaries.
  // For efficiency, use a composite query approach: each card loads its own detail.
  // (In a larger app we'd denormalize; for now do per-card queries.)

  if (!employees || !tasks || !prizes) {
    return <div className="p-8 space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24 w-full" />)}</div>;
  }

  const selectedEmployee = selectedId ? employees.find((e) => e._id === selectedId) : null;

  const handleAddEmployee = async () => {
    if (!newEmp.name || !newEmp.pin) { toast.error("Name and PIN are required."); return; }
    setAdding(true);
    try {
      await addEmployee({ name: newEmp.name, role: newEmp.role, pin: newEmp.pin, hireDate: newEmp.hireDate || undefined });
      toast.success(`${newEmp.name} added!`);
      setNewEmp({ name: "", role: "", pin: "", hireDate: "" });
      setView("dashboard");
    } catch { toast.error("Failed to add employee."); }
    finally { setAdding(false); }
  };

  const NAV: { id: AdminView; icon: typeof LayoutDashboard; label: string }[] = [
    { id: "dashboard", icon: LayoutDashboard, label: "Dashboard" },
    { id: "leaderboard", icon: Trophy, label: "Leaderboard" },
    { id: "tasks", icon: ListChecks, label: "Manage Tasks" },
    { id: "prizes", icon: Gift, label: "Prizes" },
    { id: "add", icon: Plus, label: "Add Employee" },
  ];

  return (
    <div className="flex h-full min-h-[600px]">
      {/* Sidebar */}
      <aside className="w-52 bg-slate-900 flex flex-col shrink-0 rounded-l-2xl">
        <div className="p-5 border-b border-slate-800">
          <p className="text-[10px] text-slate-600 uppercase tracking-widest mb-1">Admin</p>
          <p className="text-white font-extrabold flex items-center gap-2"><Trophy className="w-4 h-4 text-amber-700" /> RaiseTracker</p>
        </div>
        <nav className="flex-1 p-3 space-y-1">
          {NAV.map(({ id, icon: Icon, label }) => (
            <button
              key={id}
              onClick={() => { setView(id); setSelectedId(null); }}
              className={cn(
                "w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer text-left",
                view === id && !selectedId ? "bg-slate-700 text-white" : "text-slate-600 hover:text-white hover:bg-slate-800"
              )}
            >
              <Icon className="w-4 h-4 shrink-0" /> {label}
            </button>
          ))}
        </nav>
        <div className="p-3">
          <button onClick={onLogout} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-slate-600 hover:text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer">
            <LogOut className="w-4 h-4" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex-1 overflow-auto p-6">

        {/* Employee detail */}
        {selectedEmployee && (
          <AdminEmployeeDetail
            employee={selectedEmployee}
            tasks={tasks}
            onBack={() => { setSelectedId(null); setView("dashboard"); }}
          />
        )}

        {/* Dashboard */}
        {view === "dashboard" && !selectedEmployee && (
          <div className="space-y-5 max-w-5xl">
            <div>
              <h1 className="text-xl font-bold">Employee Overview</h1>
              <p className="text-sm text-muted-foreground">{plural(employees.length, "employee")} · Click a card to manage</p>
            </div>
            <div className="relative max-w-sm">
              <Users className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input placeholder="Search employees..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
            </div>
            {employees.length === 0 && (
              <div className="rounded-xl border bg-muted/20 p-8 text-center space-y-3">
                <Users className="w-8 h-8 text-muted-foreground mx-auto" />
                <p className="font-medium">No employees yet</p>
                <Button size="sm" onClick={() => setView("add")} className="gap-1"><Plus className="w-3.5 h-3.5" /> Add First Employee</Button>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {employees
                .filter((e) => !search || e.name.toLowerCase().includes(search.toLowerCase()) || e.role.toLowerCase().includes(search.toLowerCase()))
                .map((emp) => (
                  <EmployeeCard key={emp._id} employee={emp} tasks={tasks} onClick={() => { setSelectedId(emp._id); setView("employee"); }} />
                ))}
            </div>
          </div>
        )}

        {/* Leaderboard */}
        {view === "leaderboard" && !selectedEmployee && (
          <LeaderboardView employees={employees} tasks={tasks} prizes={prizes} onDeclareWinner={declareWinner} />
        )}

        {/* Tasks */}
        {view === "tasks" && !selectedEmployee && (
          <div className="space-y-5 max-w-2xl">
            <div>
              <h1 className="text-xl font-bold">Manage Tasks</h1>
              <p className="text-sm text-muted-foreground">Bonus tasks employees can complete for extra points.</p>
            </div>
            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-sm">Add New Task</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <Input placeholder="Task description..." value={newTask.title} onChange={(e) => setNewTask({ ...newTask, title: e.target.value })} className="sm:col-span-1" />
                  <Input type="number" min="1" max="500" placeholder="Points" value={newTask.points} onChange={(e) => setNewTask({ ...newTask, points: parseInt(e.target.value) || 0 })} />
                  <Select value={newTask.category} onValueChange={(v) => setNewTask({ ...newTask, category: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{TASK_CATS.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <Button size="sm" onClick={() => { if (!newTask.title) return; addTask(newTask).then(() => { toast.success("Task added"); setNewTask({ title: "", points: 20, category: "other" }); }).catch(() => toast.error("Failed")); }} className="gap-1">
                  <Plus className="w-3.5 h-3.5" /> Add Task
                </Button>
              </CardContent>
            </Card>
            <div className="space-y-2">
              {tasks.map((task) => (
                <div key={task._id} className={cn("rounded-xl border bg-card p-3 flex items-center gap-3", !task.active && "opacity-50")}>
                  <span className={cn("text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0", TASK_CAT_COLORS[task.category] ?? TASK_CAT_COLORS.other)}>{task.category}</span>
                  <p className="flex-1 text-sm">{task.title}</p>
                  <span className="text-xs font-bold text-amber-700 tabular-nums">★ {task.points}</span>
                  <Button variant="ghost" size="sm" onClick={() => updateTask({ taskId: task._id, active: !task.active }).catch(() => toast.error("Failed"))} className="text-xs h-7">
                    {task.active ? "Pause" : "Activate"}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => removeTask({ taskId: task._id }).catch(() => toast.error("Failed"))} className="text-destructive hover:bg-destructive/10 h-7 w-7 p-0">
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Prizes */}
        {view === "prizes" && !selectedEmployee && (
          <div className="space-y-5 max-w-xl">
            <div>
              <h1 className="text-xl font-bold">Prizes</h1>
              <p className="text-sm text-muted-foreground">Monthly prizes the leaderboard winner earns.</p>
            </div>
            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-sm">Add New Prize</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-4 gap-2">
                  <Input placeholder="🎁" value={newPrize.icon} onChange={(e) => setNewPrize({ ...newPrize, icon: e.target.value })} className="text-center text-lg col-span-1" />
                  <Input placeholder="Prize name..." value={newPrize.title} onChange={(e) => setNewPrize({ ...newPrize, title: e.target.value })} className="col-span-3" />
                </div>
                <Input placeholder="Description..." value={newPrize.description} onChange={(e) => setNewPrize({ ...newPrize, description: e.target.value })} />
                <Button size="sm" onClick={() => { if (!newPrize.title) return; addPrize(newPrize).then(() => { toast.success("Prize added"); setNewPrize({ title: "", icon: "🎁", description: "" }); }).catch(() => toast.error("Failed")); }} className="gap-1">
                  <Plus className="w-3.5 h-3.5" /> Add Prize
                </Button>
              </CardContent>
            </Card>
            <div className="space-y-2">
              {prizes.map((prize) => (
                <div key={prize._id} className={cn("rounded-xl border bg-card p-4 flex items-center gap-3", !prize.active && "opacity-50")}>
                  <span className="text-2xl">{prize.icon}</span>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-sm">{prize.title}</p>
                    <p className="text-xs text-muted-foreground">{prize.description}</p>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => updatePrize({ prizeId: prize._id, active: !prize.active }).catch(() => toast.error("Failed"))} className="text-xs h-7">
                    {prize.active ? "Hide" : "Show"}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => removePrize({ prizeId: prize._id }).catch(() => toast.error("Failed"))} className="text-destructive hover:bg-destructive/10 h-7 w-7 p-0">
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Add Employee */}
        {view === "add" && !selectedEmployee && (
          <div className="space-y-5 max-w-md">
            <div>
              <h1 className="text-xl font-bold">Add Employee</h1>
              <p className="text-sm text-muted-foreground">New employees start with all requirements Incomplete.</p>
            </div>
            <Card>
              <CardContent className="p-5 space-y-4">
                {([
                  { key: "name", label: "Full Name *", placeholder: "Jane Smith", type: "text" },
                  { key: "role", label: "Job Title", placeholder: "Shift Supervisor", type: "text" },
                  { key: "pin", label: "Employee PIN *", placeholder: "4-digit PIN", type: "password" },
                  { key: "hireDate", label: "Hire Date", placeholder: "", type: "date" },
                ] as const).map((f) => (
                  <div key={f.key} className="space-y-1.5">
                    <Label>{f.label}</Label>
                    <Input
                      type={f.type}
                      placeholder={f.placeholder}
                      value={newEmp[f.key]}
                      onChange={(e) => setNewEmp({ ...newEmp, [f.key]: e.target.value })}
                    />
                  </div>
                ))}
                <Button className="w-full" onClick={handleAddEmployee} disabled={adding}>
                  {adding ? "Adding..." : "Add Employee"}
                </Button>
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Employee card (loads its own data via its own component = safe hooks) ─────

function EmployeeCard({ employee, tasks, onClick }: { employee: RaiseEmployee; tasks: RaiseTask[]; onClick: () => void }) {
  const detail = useQuery(api.raiseTracker.getEmployeeDetail, { employeeId: employee._id });

  if (!detail) {
    return <Skeleton className="h-36 rounded-xl" />;
  }

  const { progress, completedTasks } = detail;
  const pts = calcPoints(progress, completedTasks, tasks);
  const { pct, met, total, eligible } = calcEligibility(progress);

  const alertCount = REQUIREMENTS.filter((r) => {
    const p = progress.find((pr) => pr.requirementId === r.id);
    return p && ((p.status === "complete" && expiryState(p.expiryDate) === "expired") || (p.status === "complete" && expiryState(p.expiryDate) === "soon"));
  }).length;

  return (
    <button
      onClick={onClick}
      className="text-left bg-card rounded-xl border hover:shadow-md hover:border-primary/30 transition-all cursor-pointer p-4 space-y-3"
    >
      <div className="flex justify-between items-start">
        <div>
          <p className="font-bold">{employee.name}</p>
          <p className="text-xs text-muted-foreground">{employee.role}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <span className={cn("text-[10px] font-bold px-2 py-0.5 rounded-full", eligible ? "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400" : "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400")}>
            {eligible ? "✓ Eligible" : "Not Yet"}
          </span>
          {alertCount > 0 && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400">
              ⚠ {alertCount} alert{alertCount > 1 ? "s" : ""}
            </span>
          )}
        </div>
      </div>
      <div className="flex justify-between items-center">
        <PtsBadge pts={pts} />
        <span className="text-xs text-muted-foreground">{met}/{total} required</span>
      </div>
      <div className="h-1.5 rounded-full bg-muted overflow-hidden">
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: eligible ? "#16a34a" : pct >= 60 ? "#d97706" : "#dc2626" }} />
      </div>
      <p className="text-[11px] text-muted-foreground font-mono">{pct}% complete</p>
    </button>
  );
}

// ── Leaderboard view ──────────────────────────────────────────────────────────

function LeaderboardView({
  employees,
  tasks,
  prizes,
  onDeclareWinner,
}: {
  employees: RaiseEmployee[];
  tasks: RaiseTask[];
  prizes: RaisePrize[];
  onDeclareWinner: ReturnType<typeof useMutation<typeof api.raiseTracker.declareWinner>>;
}) {
  const month = currentMonth();
  const [declaring, setDeclaring] = useState<string | null>(null);

  const allPoints = useQuery(api.raiseTracker.listAllEmployeePoints);

  const board = useMemo(() => {
    if (!allPoints) return employees.map((emp) => ({ emp, pts: 0, loading: true }));
    return employees.map((emp) => {
      const empData = allPoints.find((d) => d.employeeId === emp._id);
      const pts = empData ? calcPoints(empData.progress, empData.completedTasks, tasks) : 0;
      return { emp, pts, loading: false };
    }).sort((a, b) => b.pts - a.pts);
  }, [employees, allPoints, tasks]);

  const handleDeclare = async (emp: RaiseEmployee, pts: number) => {
    setDeclaring(emp._id);
    try {
      await onDeclareWinner({ employeeId: emp._id, month, points: pts });
      toast.success(`🏆 ${emp.name} declared winner for ${fmtMonth(month)}!`);
    } catch { toast.error("Failed to declare winner."); }
    finally { setDeclaring(null); }
  };

  return (
    <div className="space-y-5 max-w-2xl">
      <div>
        <h1 className="text-xl font-bold flex items-center gap-2"><Trophy className="w-5 h-5 text-amber-700" /> Leaderboard</h1>
        <p className="text-sm text-muted-foreground">{fmtMonth(month)} standings</p>
      </div>
      <div className="space-y-2">
        {board.map(({ emp, pts, loading }, i) => {
          const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : null;
          return (
            <div key={emp._id} className={cn("rounded-xl border bg-card p-4 flex items-center gap-3", i === 0 && "border-amber-300 dark:border-amber-700")}>
              <div className={cn("w-9 h-9 rounded-full flex items-center justify-center font-extrabold shrink-0 border-2", i === 0 ? "bg-amber-100 border-amber-400 text-lg" : i === 1 ? "bg-slate-100 border-slate-300" : i === 2 ? "bg-orange-50 border-orange-300 text-sm" : "bg-muted border-muted-foreground/20 text-sm")}>
                {medal ?? `#${i + 1}`}
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-semibold">{emp.name}</p>
                <p className="text-xs text-muted-foreground">{emp.role}</p>
              </div>
              {loading ? <Skeleton className="h-7 w-20" /> : <PtsBadge pts={pts} />}
              {i === 0 && !loading && (
                <Button
                  size="sm"
                  onClick={() => handleDeclare(emp, pts)}
                  disabled={declaring === emp._id}
                  className="bg-gradient-to-r from-amber-400 to-red-500 text-white border-0 gap-1 shrink-0"
                >
                  <Trophy className="w-3.5 h-3.5" />
                  {declaring === emp._id ? "Saving..." : "Declare Winner"}
                </Button>
              )}
            </div>
          );
        })}
      </div>
      <Card>
        <CardHeader className="pb-2 pt-4 px-4">
          <CardTitle className="text-sm text-amber-700 dark:text-amber-400 flex items-center gap-1.5"><Gift className="w-4 h-4" /> This Month's Prizes</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {prizes.filter((p) => p.active).length === 0 && <p className="px-4 py-3 text-sm text-muted-foreground italic">No active prizes. Add some in the Prizes section.</p>}
          {prizes.filter((p) => p.active).map((p, i, arr) => (
            <div key={p._id} className={cn("flex items-center gap-3 px-4 py-3", i < arr.length - 1 && "border-b")}>
              <span className="text-2xl">{p.icon}</span>
              <div><p className="font-semibold text-sm">{p.title}</p><p className="text-xs text-muted-foreground">{p.description}</p></div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

// ── Root page ─────────────────────────────────────────────────────────────────

function RaiseTrackerInner() {
  const employees = useQuery(api.raiseTracker.listEmployees);
  const currentUser = useQuery(api.users.getCurrentUser);
  const [session, setSession] = useState<Session | null>(null);
  const [adminAutoSet, setAdminAutoSet] = useState(false);

  const isAdmin = currentUser?.role === "admin";

  useEffect(() => {
    if (isAdmin && !session && !adminAutoSet) {
      setAdminAutoSet(true);
      setSession({ type: "admin" });
    }
  }, [isAdmin, session, adminAutoSet]);

  if (!employees || currentUser === undefined) {
    return <div className="p-8 space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}</div>;
  }

  if (!session) {
    if (isAdmin) {
      // Waiting for useEffect to fire
      return <div className="p-8 space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}</div>;
    }
    return <ModeChooser employees={employees} onSession={setSession} />;
  }

  if (session.type === "admin") {
    return <AdminDashboard onLogout={() => { setSession(null); setAdminAutoSet(false); }} />;
  }

  return <EmployeeView employeeId={session.employeeId} onLogout={() => setSession(null)} />;
}

export default function RaiseTrackerPage() {
  return (
    <div className="h-full overflow-auto">
      <div className="max-w-6xl mx-auto p-4 md:p-6">
        <div className="mb-5">
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Trophy className="w-6 h-6 text-amber-700" /> RaiseTracker
          </h1>
          <p className="text-sm text-muted-foreground">Employee raise eligibility, bonus tasks & leaderboard</p>
        </div>
        <Unauthenticated>
          <div className="rounded-xl border bg-muted/20 p-8 text-center">
            <TrendingUp className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
            <p className="text-sm text-muted-foreground">Please sign in to access RaiseTracker.</p>
          </div>
        </Unauthenticated>
        <Authenticated>
          <RaiseTrackerInner />
        </Authenticated>
      </div>
    </div>
  );
}
