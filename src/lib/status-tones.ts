// Shared status design tokens. Every place that shows a status picks one of these four tones,
// so red always means "act now" and colour is never the only cue (each tone has an icon).
// Each pair below is checked against WCAG AA in status-tones.test.ts.
import { CircleCheck, Info, OctagonAlert, TriangleAlert, type LucideIcon } from "lucide-react";

export type StatusTone = "critical" | "warning" | "success" | "info";

export const STATUS_TONE_LIST: StatusTone[] = ["critical", "warning", "success", "info"];

type ToneClasses = {
  /** Pale fill + dark text + 3:1 border: badges and banners */
  soft: string;
  /** Strong fill + white text: the most urgent badge in a group */
  solid: string;
  /** Icon colour on the soft fill */
  icon: string;
  /** Text or numbers straight on a card or page, with no tinted fill */
  text: string;
  /** Outline for a card that carries this status */
  border: string;
  /** Small filled marker next to a text label */
  dot: string;
};

// Literal class strings so Tailwind can see them. Keep in sync with STATUS_TONE_COLORS.
export const STATUS_TONES: Record<StatusTone, ToneClasses> = {
  critical: {
    soft: "bg-red-50 text-red-800 border-red-600",
    solid: "bg-red-700 text-white border-red-700",
    icon: "text-red-700",
    text: "text-red-700",
    border: "border-red-600",
    dot: "bg-red-700",
  },
  warning: {
    soft: "bg-amber-50 text-amber-900 border-amber-700",
    solid: "bg-amber-800 text-white border-amber-800",
    icon: "text-amber-700",
    text: "text-amber-800",
    border: "border-amber-700",
    dot: "bg-amber-700",
  },
  success: {
    soft: "bg-emerald-50 text-emerald-900 border-emerald-600",
    solid: "bg-emerald-800 text-white border-emerald-800",
    icon: "text-emerald-700",
    text: "text-emerald-700",
    border: "border-emerald-600",
    dot: "bg-emerald-700",
  },
  info: {
    soft: "bg-slate-100 text-slate-800 border-slate-500",
    solid: "bg-slate-700 text-white border-slate-700",
    icon: "text-slate-600",
    text: "text-slate-600",
    border: "border-slate-500",
    dot: "bg-slate-600",
  },
};

/** The Tailwind palette keys behind each class above, used by the contrast tests. */
export const STATUS_TONE_COLORS: Record<
  StatusTone,
  { bg: string; text: string; icon: string; border: string; solid: string; onCard: string; dot: string }
> = {
  critical: { bg: "red-50", text: "red-800", icon: "red-700", border: "red-600", solid: "red-700", onCard: "red-700", dot: "red-700" },
  warning: { bg: "amber-50", text: "amber-900", icon: "amber-700", border: "amber-700", solid: "amber-800", onCard: "amber-800", dot: "amber-700" },
  success: { bg: "emerald-50", text: "emerald-900", icon: "emerald-700", border: "emerald-600", solid: "emerald-800", onCard: "emerald-700", dot: "emerald-700" },
  info: { bg: "slate-100", text: "slate-800", icon: "slate-600", border: "slate-500", solid: "slate-700", onCard: "slate-600", dot: "slate-600" },
};

export const STATUS_ICONS: Record<StatusTone, LucideIcon> = {
  critical: OctagonAlert,
  warning: TriangleAlert,
  success: CircleCheck,
  info: Info,
};

/** Incident severity on the four tones: high and critical need action now, moderate is a heads-up. */
export const SEVERITY_TONE: Record<string, StatusTone> = {
  critical: "critical",
  high: "critical",
  moderate: "warning",
  low: "info",
};

/** Incident status: open needs action, under review is in hand, closed is done. */
export const INCIDENT_STATUS_TONE: Record<string, StatusTone> = {
  open: "critical",
  under_review: "warning",
  closed: "success",
};

/** Screen-reader prefix so the meaning never depends on seeing the colour. */
export const STATUS_TONE_LABELS: Record<StatusTone, string> = {
  critical: "Critical",
  warning: "Warning",
  success: "Done",
  info: "Info",
};
