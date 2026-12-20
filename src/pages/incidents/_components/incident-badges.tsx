import { StatusBadge } from "@/components/status-badge.tsx";
import { INCIDENT_STATUS_TONE, SEVERITY_TONE } from "@/lib/status-tones.ts";

const STATUS_LABELS: Record<string, string> = { open: "Open", under_review: "Under Review", closed: "Closed" };

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Severity on the shared tones: high/critical red, moderate amber, low grey, each with an icon. */
export function SeverityBadge({ severity, className }: { severity: string; className?: string }) {
  return (
    <StatusBadge tone={SEVERITY_TONE[severity] ?? "info"} solid={severity === "critical"} className={className}>
      {capitalize(severity)}
    </StatusBadge>
  );
}

export function IncidentStatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <StatusBadge tone={INCIDENT_STATUS_TONE[status] ?? "info"} className={className}>
      {STATUS_LABELS[status] ?? capitalize(status)}
    </StatusBadge>
  );
}
