import { CheckCircle2, CircleAlert, CircleSlash, TriangleAlert } from "lucide-react";
import type { StatusInfo, TrackedStatus } from "@/convex/residentVaccineLogic.ts";
import { displayDate } from "@/lib/day.ts";
import { cn } from "@/lib/utils.ts";

// Fixed light tints: the app's palette stays light in both modes, so dark-only tints read poorly
const STYLE: Record<TrackedStatus, { cls: string; icon: typeof CheckCircle2 }> = {
  current: { cls: "bg-emerald-50 text-emerald-800", icon: CheckCircle2 },
  due: { cls: "bg-amber-50 text-amber-900", icon: CircleAlert },
  declined: { cls: "bg-muted text-muted-foreground", icon: CircleSlash },
  positive: { cls: "bg-red-50 text-red-800", icon: TriangleAlert },
};

/** Compact pill for one tracked vaccine; the title shows the last dose. */
export default function VaccineStatusPill({ label, info, className }: { label?: string; info: StatusInfo; className?: string }) {
  const { cls, icon: Icon } = STYLE[info.status];
  const last = info.last ? ` · last ${displayDate(info.last.date)}` : "";
  return (
    <span title={`${info.detail}${last}`} className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium", cls, className)}>
      <Icon className="size-3 shrink-0" />{label ?? info.detail}
    </span>
  );
}
