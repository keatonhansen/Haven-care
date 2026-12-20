import type { ReactNode } from "react";
import { Accessibility, CircleHelp, Footprints, HeartPulse, Lock, ShieldCheck, Siren, Utensils } from "lucide-react";
import { StatusBadge } from "@/components/status-badge.tsx";
import { CODE_STATUS_SHORT } from "@/convex/codeStatusLogic.ts";
import type { CodeStatus } from "@/convex/codeStatusLogic.ts";
import { CODE_STATUS_COLORS } from "@/lib/code-status.ts";
import type { FallRiskLevel, SafetyField, SafetySummary } from "@/convex/residentSafetyLogic.ts";
import { cn } from "@/lib/utils.ts";
import { SAFETY_LABELS, type SafetyKey } from "@/lib/safety-fields.ts";

// One chip per safety fact. Recorded values use their status style; anything nobody has filled in
// is an amber "Not recorded" chip, and anything the viewer's role can't see says so. Never blank.

const FALL_LABEL: Record<FallRiskLevel, string> = { high: "High fall risk", moderate: "Moderate fall risk", low: "Low fall risk" };

/** `named` spells out which fact is missing, for places without a label next to the chip. */
export function NotRecordedChip({ field, named = false }: { field: SafetyKey; named?: boolean }) {
  const text = field === "allergies" ? "Allergies not recorded" : named ? `${SAFETY_LABELS[field]} not recorded` : "Not recorded";
  return (
    <StatusBadge tone="warning" icon={CircleHelp} data-testid={`missing-${field}`}>
      {text}
    </StatusBadge>
  );
}

function RestrictedChip({ field }: { field: SafetyKey }) {
  return (
    <span
      data-testid={`restricted-${field}`}
      className="inline-flex w-fit items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground"
    >
      <Lock className="size-3" aria-hidden /> Not shown for your role
    </span>
  );
}

function CodeChip({ code }: { code: CodeStatus }) {
  return (
    <span className={cn("inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold whitespace-nowrap", CODE_STATUS_COLORS[code])}>
      <HeartPulse className="size-3" aria-hidden /> {CODE_STATUS_SHORT[code]}
    </span>
  );
}

function NeutralChip({ children, icon: Icon }: { children: ReactNode; icon: typeof Utensils }) {
  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-[11px] font-semibold text-foreground">
      <Icon className="size-3 shrink-0 text-muted-foreground" aria-hidden />
      <span className="truncate">{children}</span>
    </span>
  );
}

function renderField<T>(field: SafetyKey, value: SafetyField<T>, recorded: (v: T) => ReactNode, named: boolean) {
  if (value.state === "missing") return <NotRecordedChip field={field} named={named} />;
  if (value.state === "restricted") return <RestrictedChip field={field} />;
  return recorded(value.value);
}

type ValueProps = { field: SafetyKey; summary: SafetySummary; compact?: boolean; named?: boolean };

/** The value chip for one safety fact; `compact` keeps allergies to a count on phones. */
export function SafetyValue({ field, summary, compact = false, named = false }: ValueProps) {
  const show = <T,>(value: SafetyField<T>, recorded: (v: T) => ReactNode) => renderField(field, value, recorded, named);
  switch (field) {
    case "codeStatus":
      return show(summary.codeStatus, (c) => <CodeChip code={c} />);
    case "allergies":
      return show(summary.allergies, (a) =>
        a.kind === "nkda" ? (
          <StatusBadge tone="info" icon={ShieldCheck}>NKDA</StatusBadge>
        ) : (
          <StatusBadge tone="critical" solid className="max-w-full whitespace-normal text-left" title={a.list.join(", ")}>
            {compact && a.list.length > 2 ? `${a.list.slice(0, 2).join(", ")} +${a.list.length - 2}` : a.list.join(", ")}
          </StatusBadge>
        ),
      );
    case "diet":
      return show(summary.diet, (d) => <NeutralChip icon={Utensils}>{d}</NeutralChip>);
    case "fallRisk":
      return show(summary.fallRisk, (f) =>
        f.level === "low" ? (
          <NeutralChip icon={Footprints}>{FALL_LABEL.low}</NeutralChip>
        ) : (
          <StatusBadge tone={f.level === "high" ? "critical" : "warning"} icon={Footprints}>{FALL_LABEL[f.level]}</StatusBadge>
        ),
      );
    case "mobility":
      return show(summary.mobility, (m) => <NeutralChip icon={Accessibility}>{m.label}</NeutralChip>);
    case "evacuation":
      return show(summary.evacuation, (e) =>
        e.assistance === "two_assist" || e.assistance === "carry" ? (
          <StatusBadge tone="warning" icon={Siren}>{e.label}</StatusBadge>
        ) : (
          <NeutralChip icon={Siren}>{e.label}</NeutralChip>
        ),
      );
  }
}
