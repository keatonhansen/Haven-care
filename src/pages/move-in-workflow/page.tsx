import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id, Doc } from "@/convex/_generated/dataModel.d.ts";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { toast } from "sonner";
import {
  ArrowRight, CheckCircle2, Clock, Home, LogOut, DollarSign,
  CalendarDays, User, ChevronRight, Building2, TrendingUp,
  AlertCircle,
} from "lucide-react";
import { format, parseISO } from "date-fns";
import { motion } from "motion/react";
import { cn } from "@/lib/utils.ts";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription } from "@/components/ui/empty.tsx";

// ─── Progress ring ────────────────────────────────────────────────────────────

function ProgressRing({ pct, size = 52, done }: { pct: number; size?: number; done?: boolean }) {
  const r = (size - 8) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ - (pct / 100) * circ;
  return (
    <svg width={size} height={size} className="shrink-0">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="hsl(var(--muted))" strokeWidth={5} />
      <circle
        cx={size / 2} cy={size / 2} r={r} fill="none"
        stroke={done ? "hsl(142 71% 45%)" : pct > 0 ? "hsl(var(--primary))" : "hsl(var(--muted))"}
        strokeWidth={5} strokeDasharray={circ} strokeDashoffset={offset}
        strokeLinecap="round" transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: "stroke-dashoffset 0.4s ease" }}
      />
      <text
        x={size / 2} y={size / 2 + 4}
        textAnchor="middle" fontSize={10} fontWeight="600"
        fill={done ? "hsl(142 71% 35%)" : "hsl(var(--foreground))"}
      >
        {done ? "✓" : `${pct}%`}
      </text>
    </svg>
  );
}

// ─── Deposit status badge ─────────────────────────────────────────────────────

function DepositBadge({ status }: { status: string | undefined }) {
  if (!status) return <Badge variant="outline" className="text-xs">Not tracked</Badge>;
  const map: Record<string, { label: string; class: string }> = {
    pending:  { label: "Pending",  class: "bg-amber-100 text-amber-700 border-amber-200" },
    received: { label: "Received", class: "bg-blue-100 text-blue-700 border-blue-200"   },
    applied:  { label: "Applied",  class: "bg-green-100 text-green-800 border-green-200" },
    returned: { label: "Returned", class: "bg-gray-100 text-gray-600 border-gray-200"   },
  };
  const s = map[status] ?? { label: status, class: "" };
  return <Badge variant="outline" className={cn("text-xs", s.class)}>{s.label}</Badge>;
}

// ─── Deposit / room editor ────────────────────────────────────────────────────

function TrackingEditor({
  leadId, tracking,
}: {
  leadId: Id<"leads">;
  tracking: Doc<"move_in_tracking"> | null | undefined;
}) {
  const upsert = useMutation(api.moveInWorkflow.upsertTracking);
  const [depositAmount, setDepositAmount] = useState(String(tracking?.depositAmount ?? ""));
  const [depositStatus, setDepositStatus] = useState(tracking?.depositStatus ?? "");
  const [depositReceivedDate, setDepositReceivedDate] = useState(tracking?.depositReceivedDate ?? "");
  const [depositNotes, setDepositNotes] = useState(tracking?.depositNotes ?? "");
  const [roomNumber, setRoomNumber] = useState(tracking?.roomNumber ?? "");
  const [moveInDate, setMoveInDate] = useState(tracking?.moveInDate ?? "");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await upsert({
        leadId,
        depositAmount: depositAmount ? parseFloat(depositAmount) : undefined,
        depositStatus: (depositStatus as Doc<"move_in_tracking">["depositStatus"]) ?? undefined,
        depositReceivedDate: depositReceivedDate || undefined,
        depositNotes: depositNotes || undefined,
        roomNumber: roomNumber || undefined,
        moveInDate: moveInDate || undefined,
      });
      toast.success("Saved");
    } catch {
      toast.error("Failed to save");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label className="text-xs">Room Number</Label>
          <Input value={roomNumber} onChange={(e) => setRoomNumber(e.target.value)} placeholder="e.g. 105" className="h-8 text-sm" />
        </div>
        <div>
          <Label className="text-xs">Move-In Date</Label>
          <Input type="date" value={moveInDate} onChange={(e) => setMoveInDate(e.target.value)} className="h-8 text-sm" />
        </div>
        <div>
          <Label className="text-xs">Deposit Amount ($)</Label>
          <Input type="number" value={depositAmount} onChange={(e) => setDepositAmount(e.target.value)} placeholder="0.00" className="h-8 text-sm" />
        </div>
        <div>
          <Label className="text-xs">Deposit Status</Label>
          <Select value={depositStatus} onValueChange={setDepositStatus}>
            <SelectTrigger className="h-8 text-sm"><SelectValue placeholder="Select…" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="received">Received</SelectItem>
              <SelectItem value="applied">Applied</SelectItem>
              <SelectItem value="returned">Returned</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-xs">Date Received</Label>
          <Input type="date" value={depositReceivedDate} onChange={(e) => setDepositReceivedDate(e.target.value)} className="h-8 text-sm" />
        </div>
        <div>
          <Label className="text-xs">Notes</Label>
          <Textarea value={depositNotes} onChange={(e) => setDepositNotes(e.target.value)} rows={1} className="text-sm py-1.5" placeholder="Any deposit notes…" />
        </div>
      </div>
      <Button size="sm" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
    </div>
  );
}

// ─── Resident workflow card ───────────────────────────────────────────────────

type WorkflowSummary = {
  lead: Doc<"leads">;
  type: "move_in" | "move_out";
  onboardingProgress: number;
  moveOutProgress: number;
  onboardingComplete: boolean;
  moveOutComplete: boolean;
  tracking: Doc<"move_in_tracking"> | null;
};

function ResidentCard({ item }: { item: WorkflowSummary }) {
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(false);
  const tracking = useQuery(api.moveInWorkflow.getTracking, { leadId: item.lead._id });

  const isMoveIn = item.type === "move_in";
  const progress = isMoveIn ? item.onboardingProgress : item.moveOutProgress;
  const isComplete = isMoveIn ? item.onboardingComplete : item.moveOutComplete;
  const name = `${item.lead.firstName} ${item.lead.lastName}`;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn("rounded-xl border shadow-sm overflow-hidden", isComplete && "opacity-75")}
    >
      {/* Card header — always visible */}
      <div
        className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-muted/20 transition-colors"
        onClick={() => setExpanded((p) => !p)}
      >
        {/* Type icon */}
        <div className={cn(
          "w-9 h-9 rounded-xl flex items-center justify-center shrink-0",
          isMoveIn ? "bg-green-100" : "bg-orange-100"
        )}>
          {isMoveIn
            ? <Home className="w-4.5 h-4.5 text-green-700" />
            : <LogOut className="w-4.5 h-4.5 text-orange-700" />
          }
        </div>

        {/* Name + meta */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-semibold text-sm">{name}</span>
            <Badge
              variant="outline"
              className={cn("text-xs", isMoveIn
                ? "bg-green-50 text-green-700 border-green-200"
                : "bg-orange-50 text-orange-700 border-orange-200"
              )}
            >
              {isMoveIn ? "Move-In" : "Move-Out"}
            </Badge>
            {isComplete && <Badge variant="secondary" className="text-xs gap-0.5"><CheckCircle2 className="w-3 h-3" />Complete</Badge>}
          </div>
          <div className="flex items-center gap-3 mt-0.5 text-xs text-muted-foreground flex-wrap">
            {item.lead.unitNumber && <span className="flex items-center gap-1"><Building2 className="w-3 h-3" />Room {item.lead.unitNumber}</span>}
            {item.lead.moveInDate && isMoveIn && <span className="flex items-center gap-1"><CalendarDays className="w-3 h-3" />{format(parseISO(item.lead.moveInDate), "MMM d, yyyy")}</span>}
            {item.lead.moveOutDate && !isMoveIn && <span className="flex items-center gap-1"><CalendarDays className="w-3 h-3" />{format(parseISO(item.lead.moveOutDate), "MMM d, yyyy")}</span>}
            {isMoveIn && item.tracking && <DepositBadge status={item.tracking.depositStatus} />}
          </div>
        </div>

        {/* Progress ring + chevron */}
        <div className="flex items-center gap-2">
          <ProgressRing pct={progress} done={isComplete} />
          <ChevronRight className={cn("w-4 h-4 text-muted-foreground transition-transform", expanded && "rotate-90")} />
        </div>
      </div>

      {/* Expanded body */}
      {expanded && (
        <div className="border-t px-4 py-4 space-y-4 bg-muted/10">
          {/* Checklist progress bars */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {isMoveIn && (
              <div className="rounded-lg border bg-card p-3">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-medium">Onboarding Checklist</span>
                  <span className="text-xs font-bold text-primary">{item.onboardingProgress}%</span>
                </div>
                <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
                  <div
                    className={cn("h-full rounded-full transition-all", item.onboardingComplete ? "bg-green-500" : "bg-primary")}
                    style={{ width: `${item.onboardingProgress}%` }}
                  />
                </div>
                {item.onboardingComplete && <p className="text-xs text-green-700 mt-1.5 flex items-center gap-1"><CheckCircle2 className="w-3 h-3" />Complete</p>}
              </div>
            )}
            {!isMoveIn && (
              <div className="rounded-lg border bg-card p-3">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-medium">Move-Out Checklist</span>
                  <span className="text-xs font-bold text-orange-700">{item.moveOutProgress}%</span>
                </div>
                <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
                  <div
                    className={cn("h-full rounded-full transition-all", item.moveOutComplete ? "bg-green-500" : "bg-orange-500")}
                    style={{ width: `${item.moveOutProgress}%` }}
                  />
                </div>
                {item.moveOutComplete && <p className="text-xs text-green-700 mt-1.5 flex items-center gap-1"><CheckCircle2 className="w-3 h-3" />Complete</p>}
              </div>
            )}

            {/* Deposit card (move-in only) */}
            {isMoveIn && (
              <div className="rounded-lg border bg-card p-3">
                <div className="flex items-center gap-1.5 mb-1">
                  <DollarSign className="w-3.5 h-3.5 text-muted-foreground" />
                  <span className="text-xs font-medium">Deposit</span>
                </div>
                {item.tracking?.depositAmount ? (
                  <p className="text-lg font-bold">${item.tracking.depositAmount.toLocaleString()}</p>
                ) : (
                  <p className="text-xs text-muted-foreground">Not set</p>
                )}
                <DepositBadge status={item.tracking?.depositStatus} />
              </div>
            )}
          </div>

          {/* Deposit / room assignment editor (move-in only) */}
          {isMoveIn && (
            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Room & Deposit</p>
              {tracking === undefined
                ? <Skeleton className="h-24 w-full" />
                : <TrackingEditor leadId={item.lead._id} tracking={tracking} />
              }
            </div>
          )}

          {/* Open resident button */}
          <Button
            size="sm"
            variant="secondary"
            className="gap-1.5 w-full sm:w-auto"
            onClick={() => navigate(`/leads/${item.lead._id}`)}
          >
            <User className="w-3.5 h-3.5" />
            Open Resident Profile
            <ArrowRight className="w-3.5 h-3.5" />
          </Button>
        </div>
      )}
    </motion.div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function MoveInWorkflowPage() {
  const data = useQuery(api.moveInWorkflow.overview, {});
  const [tab, setTab] = useState<"all" | "move_in" | "move_out">("all");

  const loading = data === undefined;

  const filtered = data?.filter((d) => tab === "all" || d.type === tab) ?? [];
  const moveIns = data?.filter((d) => d.type === "move_in") ?? [];
  const moveOuts = data?.filter((d) => d.type === "move_out") ?? [];
  const inProgressMoveIns = moveIns.filter((d) => !d.onboardingComplete);
  const inProgressMoveOuts = moveOuts.filter((d) => !d.moveOutComplete);

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-6">
      {/* Page header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Move-In / Move-Out Workflow</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Track checklists, room assignments, and deposits for residents in transition.
        </p>
      </div>

      {/* KPI cards */}
      {loading ? (
        <div className="grid grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 rounded-xl" />)}
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-4">
          <Card>
            <CardContent className="pt-4 pb-4 text-center">
              <div className="flex items-center justify-center gap-1.5 mb-1">
                <Home className="w-4 h-4 text-green-700" />
                <p className="text-xs text-muted-foreground font-medium">Active Move-Ins</p>
              </div>
              <p className="text-3xl font-bold">{inProgressMoveIns.length}</p>
              <p className="text-xs text-muted-foreground">{moveIns.length - inProgressMoveIns.length} complete</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4 pb-4 text-center">
              <div className="flex items-center justify-center gap-1.5 mb-1">
                <LogOut className="w-4 h-4 text-orange-700" />
                <p className="text-xs text-muted-foreground font-medium">Active Move-Outs</p>
              </div>
              <p className="text-3xl font-bold">{inProgressMoveOuts.length}</p>
              <p className="text-xs text-muted-foreground">{moveOuts.length - inProgressMoveOuts.length} complete</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4 pb-4 text-center">
              <div className="flex items-center justify-center gap-1.5 mb-1">
                <TrendingUp className="w-4 h-4 text-primary" />
                <p className="text-xs text-muted-foreground font-medium">Avg. Onboarding</p>
              </div>
              <p className="text-3xl font-bold">
                {moveIns.length
                  ? `${Math.round(moveIns.reduce((s, d) => s + d.onboardingProgress, 0) / moveIns.length)}%`
                  : "—"}
              </p>
              <p className="text-xs text-muted-foreground">across residents</p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Attention needed banner */}
      {!loading && (inProgressMoveIns.length > 0 || inProgressMoveOuts.length > 0) && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3">
          <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-sm text-amber-800">Checklists in progress</p>
            <p className="text-xs text-amber-700 mt-0.5">
              {[
                inProgressMoveIns.length > 0 && `${inProgressMoveIns.length} move-in${inProgressMoveIns.length > 1 ? "s" : ""} incomplete`,
                inProgressMoveOuts.length > 0 && `${inProgressMoveOuts.length} move-out${inProgressMoveOuts.length > 1 ? "s" : ""} incomplete`,
              ].filter(Boolean).join(" · ")}
            </p>
          </div>
        </div>
      )}

      {/* Filter tabs */}
      <div className="flex items-center gap-2">
        {(["all", "move_in", "move_out"] as const).map((f) => (
          <button
            key={f}
            onClick={() => setTab(f)}
            className={cn(
              "text-xs px-3 py-1.5 rounded-full border font-medium transition-colors cursor-pointer",
              tab === f ? "bg-primary text-primary-foreground border-transparent" : "hover:bg-accent border-border"
            )}
          >
            {f === "all" ? "All" : f === "move_in" ? "Move-Ins" : "Move-Outs"}
            {f !== "all" && (
              <span className="ml-1.5 opacity-70">
                {f === "move_in" ? moveIns.length : moveOuts.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Resident cards */}
      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 rounded-xl" />)}
        </div>
      ) : filtered.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><Home /></EmptyMedia>
            <EmptyTitle>No residents in workflow</EmptyTitle>
            <EmptyDescription>
              {tab === "all"
                ? "No residents are currently moving in or out."
                : tab === "move_in"
                  ? "No residents are currently in the move-in stage."
                  : "No residents are currently in the move-out stage."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => (
            <ResidentCard key={item.lead._id} item={item} />
          ))}
        </div>
      )}
    </div>
  );
}
