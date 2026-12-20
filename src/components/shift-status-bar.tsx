import { useState } from "react";
import { Link } from "react-router-dom";
import { useConvexAuth, useQuery } from "convex/react";
import { ClipboardPen, HeartPulse, Pill, Plus, ShieldAlert, Sun, Users, type LucideIcon } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { shiftAt } from "@/convex/careChartingLogic.ts";
import { defaultHandoffShift } from "@/convex/handoffLogic.ts";
import { minutesIntoDay, summarizePass } from "@/convex/medPassLogic.ts";
import { UNRESOLVED } from "@/convex/incidentLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { usePermissions } from "@/hooks/use-permissions.ts";
import { SHIFT_LABELS, SHIFT_TIMES } from "@/lib/care-labels.ts";
import { localDay } from "@/lib/med-safety.ts";
import { STATUS_TONES, type StatusTone } from "@/lib/status-tones.ts";
import { useNow } from "@/pages/time-clock/_lib/use-now.ts";
import { useQuickAssign } from "@/components/quick-assign/quick-assign-context.ts";
import { cn } from "@/lib/utils.ts";

type Item = { key: string; to: string; icon: LucideIcon; label: string; value: string; tone?: StatusTone };

function Chip({ item }: { item: Item }) {
  const t = item.tone ? STATUS_TONES[item.tone] : null;
  return (
    <Link
      to={item.to}
      className={cn(
        "inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium cursor-pointer transition-colors max-md:min-h-10",
        t ? t.soft : "border-border bg-card text-foreground hover:bg-accent",
      )}
    >
      <item.icon className={cn("size-3.5 shrink-0", t ? t.icon : "text-muted-foreground")} aria-hidden />
      <span className="text-muted-foreground max-sm:sr-only">{item.label}</span>
      <span className="font-semibold tabular-nums">{item.value}</span>
    </Link>
  );
}

/** Slim bar pinned above staff pages: what this shift needs to know, each item one tap from its list. */
export default function ShiftStatusBar() {
  const { isAuthenticated } = useConvexAuth();
  const { homeId } = useHomeCommunity();
  const perms = usePermissions();
  const quickAssign = useQuickAssign();
  const nowMs = useNow(60_000);
  const now = new Date(nowMs);
  const today = localDay(now);
  const [tz] = useState(() => new Date().getTimezoneOffset());
  const current = shiftAt(now);
  const handoff = defaultHandoffShift(now);
  const seesIncidents = perms.can("incidents", "edit");

  const status = useQuery(api.shiftStatus.summary, isAuthenticated ? { locationId: homeId, today, tzOffsetMinutes: tz, handoff } : "skip");
  // Same query and numbers as the Incidents page summary
  const incidents = useQuery(api.incidents.statusCounts, isAuthenticated && seesIncidents ? { locationId: homeId } : "skip");

  if (status === undefined) return <div className="border-b bg-background px-4 py-1.5"><Skeleton className="h-8 w-full max-w-2xl" /></div>;
  if (status === null) return null;

  const items: Item[] = [
    { key: "shift", to: "/scheduling", icon: Sun, label: "Shift", value: `${SHIFT_LABELS[current.shift]} · ${SHIFT_TIMES[current.shift]}` },
    { key: "duty", to: "/time-clock", icon: Users, label: "On duty", value: String(status.onDuty) },
  ];
  // 24/7 CPR coverage (R432-270-27(1)): only shown, in red, when a shift today or tomorrow has none
  if (status.cprGaps > 0) {
    items.unshift({ key: "cpr", to: "/scheduling", icon: HeartPulse, label: "No CPR coverage", value: `${status.cprGaps} shift${status.cprGaps === 1 ? "" : "s"}`, tone: "critical" });
  }
  if (status.medPass) {
    const pass = summarizePass(status.medPass, minutesIntoDay(today, today, now));
    items.push({ key: "due", to: "/medications", icon: Pill, label: "Meds due", value: String(pass.dueNow), tone: pass.dueNow > 0 ? "warning" : undefined });
    // Red only for doses actually past their window
    items.push({ key: "overdue", to: "/medications", icon: Pill, label: "Overdue", value: String(pass.overdue), tone: pass.overdue > 0 ? "critical" : undefined });
  }
  if (incidents) {
    const open = incidents.open + incidents.underReview;
    items.push({ key: "incidents", to: `/incidents?status=${UNRESOLVED}`, icon: ShieldAlert, label: "Open incidents", value: String(open), tone: open > 0 ? "warning" : undefined });
  }
  if (status.handoffSigned !== null) {
    items.push({
      key: "handoff", to: "/shift-handoff", icon: ClipboardPen, label: "Handoff",
      value: status.handoffSigned ? "Signed" : "Not signed", tone: status.handoffSigned ? "success" : "warning",
    });
  }

  return (
    <div role="region" aria-label="Shift status" className="no-print flex items-center gap-2 border-b bg-background px-3 py-1.5 md:px-4">
      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto [scrollbar-width:none]">
        {items.map((i) => <Chip key={i.key} item={i} />)}
      </div>
      <Button size="sm" onClick={quickAssign.open} className="h-8 shrink-0 cursor-pointer max-md:h-10" aria-label="Quick Assign">
        <Plus className="size-4" /><span className="max-sm:hidden">Quick Assign</span>
      </Button>
    </div>
  );
}
