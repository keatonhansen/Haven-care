// Labels and colours shared by the resident safety header, its chips and the stage controls.
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import type { SafetySummary } from "@/convex/residentSafetyLogic.ts";

import type { SafetyKey } from "@/lib/safety-fields.ts";

export { CRITICAL_FIELDS, OTHER_FIELDS, SAFETY_LABELS, type SafetyKey } from "@/lib/safety-fields.ts";

export const STAGE_OPTIONS: { value: Doc<"leads">["stage"]; label: string }[] = [
  { value: "inquiry", label: "Inquiry" },
  { value: "tour", label: "Tour" },
  { value: "application", label: "Application" },
  { value: "approved", label: "Approved" },
  { value: "moved_in", label: "Moved In" },
  { value: "moved_out", label: "Moved Out" },
];

// Calm pipeline colours; red is kept for real alarms
export const STAGE_COLORS: Record<string, string> = {
  inquiry: "bg-sky-100 text-sky-900",
  tour: "bg-violet-100 text-violet-900",
  application: "bg-stone-200 text-stone-800",
  approved: "bg-green-100 text-green-900",
  moved_in: "bg-teal-100 text-teal-900",
  moved_out: "bg-slate-200 text-slate-800",
};

export const stageLabel = (stage: Doc<"leads">["stage"]) => STAGE_OPTIONS.find((s) => s.value === stage)?.label ?? stage;

/** Plain-language detail under a chip (e.g. when fall risk was assessed), shown on wider screens. */
export function safetyDetail(field: SafetyKey, summary: SafetySummary): string | null {
  if (field === "fallRisk" && summary.fallRisk.state === "recorded") {
    const f = summary.fallRisk.value;
    return [f.score !== null ? `Morse ${f.score}` : null, f.assessedOn ? `assessed ${f.assessedOn}` : null].filter(Boolean).join(" · ") || null;
  }
  if (field === "mobility" && summary.mobility.state === "recorded") return summary.mobility.value.detail;
  if (field === "evacuation" && summary.evacuation.state === "recorded" && summary.evacuation.value.source === "drill") {
    return "From the last fire drill";
  }
  return null;
}
