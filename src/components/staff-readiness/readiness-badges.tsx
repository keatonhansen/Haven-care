import { HeartPulse, ShieldCheck, ShieldQuestion, ShieldX } from "lucide-react";
import { DACS_LABELS, type DacsState } from "@/convex/staffReadinessLogic.ts";
import { StatusBadge } from "@/components/status-badge.tsx";
import type { StatusTone } from "@/lib/status-tones.ts";

const DACS_TONE: Record<DacsState["status"], StatusTone> = {
  cleared: "success", pending: "warning", expired: "critical", denied: "critical", missing: "critical",
};
const DACS_ICON = { cleared: ShieldCheck, pending: ShieldQuestion, expired: ShieldX, denied: ShieldX, missing: ShieldX } as const;

/** DACS background clearance badge (UCA 26B-2-120). */
export function DacsBadge({ status, short = false }: { status: DacsState["status"]; short?: boolean }) {
  const label = short ? DACS_LABELS[status].replace("No DACS on file", "No DACS") : DACS_LABELS[status];
  return <StatusBadge tone={DACS_TONE[status]} icon={DACS_ICON[status]}>{label}</StatusBadge>;
}

/** Active CPR certification badge. Missing CPR is amber per person; the red alarm is the shift coverage gap. */
export function CprBadge({ active }: { active: boolean }) {
  return <StatusBadge tone={active ? "success" : "warning"} icon={HeartPulse}>{active ? "CPR active" : "No active CPR"}</StatusBadge>;
}
