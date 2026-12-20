// Pure rules for the resident safety header (shared by the backend query, the page and tests).
// Every field is "recorded", "missing" (nobody filled it in) or "restricted" (the viewer's role
// can't see it), so the header never shows a blank.
import { allergyStatus, isPlaceholderText, listAllergies } from "./allergyLogic.ts";
import type { CodeStatus, StoredDirective } from "./codeStatusLogic.ts";
import type { Assistance } from "./evacuationLogic.ts";

export type SafetyField<T> = { state: "recorded"; value: T } | { state: "missing" } | { state: "restricted" };

export type FallRiskLevel = "low" | "moderate" | "high";
export type FallRisk = { level: FallRiskLevel; assessedOn: string | null; score: number | null };
export type AllergyValue = { kind: "allergies"; list: string[] } | { kind: "nkda" };
export type Mobility = { label: string; detail: string | null };
export type Evacuation = { assistance: Assistance; label: string; source: "profile" | "drill" };

export type SafetySummary = {
  codeStatus: SafetyField<CodeStatus>;
  allergies: SafetyField<AllergyValue>;
  diet: SafetyField<string>;
  fallRisk: SafetyField<FallRisk>;
  mobility: SafetyField<Mobility>;
  evacuation: SafetyField<Evacuation>;
};

export type SafetyInput = {
  /** Allergies and diet come from the resident record, which maintenance staff can't read */
  canSeeCareInfo: boolean;
  canSeeCodeStatus: boolean;
  canSeeFallRisk: boolean;
  canSeeEvacuation: boolean;
  advanceDirective?: StoredDirective | null;
  allergies?: string | null;
  diet?: string | null;
  mobilityAids?: string | null;
  fallRisk?: FallRisk | null;
  evacuation?: { assistance: Assistance; needs: string[]; source: "profile" | "drill" } | null;
};

const MISSING = { state: "missing" } as const;
const RESTRICTED = { state: "restricted" } as const;
const recorded = <T>(value: T) => ({ state: "recorded", value }) as const;

/** Short evacuation labels for the header (the roster uses the longer ASSISTANCE_LABELS). */
export const EVACUATION_SHORT: Record<Assistance, string> = {
  independent: "Walks out alone",
  standby: "Standby / cueing",
  one_assist: "1-person assist",
  two_assist: "2-person assist",
  carry: "Must be carried",
};

// Checked in order, so the device that needs the most help wins ("walker, wheelchair" -> Wheelchair)
const MOBILITY_RULES: { label: string; pattern: RegExp }[] = [
  { label: "Bed-bound", pattern: /bed[\s-]?(bound|fast)/ },
  { label: "Wheelchair", pattern: /wheel\s?chair/ },
  { label: "Scooter", pattern: /scooter/ },
  { label: "Walker", pattern: /walker|rollator/ },
  { label: "Cane", pattern: /\bcane\b/ },
  { label: "Ambulatory", pattern: /ambulatory|independent|no (device|aid)|walks (on own|independently)/ },
];

/**
 * One headline for how the resident gets around, from the free-text mobility aids and the
 * evacuation roster's needs. The full text stays available as `detail`.
 */
export function summarizeMobility(aids: string | null | undefined, needs: string[] = []): Mobility | null {
  const text = isPlaceholderText(aids) ? "" : (aids ?? "").trim();
  const haystack = `${text} ${needs.join(" ")}`.toLowerCase();
  if (!haystack.trim()) return null;
  const rule = MOBILITY_RULES.find((r) => r.pattern.test(haystack));
  // Aids listed but no walking device (e.g. "Eyeglasses, Hearing aid") – say so rather than guess
  return { label: rule?.label ?? "No walking aid listed", detail: text || null };
}

function allergyField(raw: string | null | undefined): SafetyField<AllergyValue> {
  const status = allergyStatus(raw);
  if (status === "allergies") return recorded({ kind: "allergies", list: listAllergies(raw) });
  if (status === "nkda") return recorded({ kind: "nkda" });
  return MISSING;
}

export function buildSafetySummary(input: SafetyInput): SafetySummary {
  const code = input.advanceDirective;
  const mobility = summarizeMobility(input.canSeeCareInfo || input.canSeeEvacuation ? input.mobilityAids : null, input.evacuation?.needs);
  const evac = input.evacuation;
  return {
    codeStatus: !input.canSeeCodeStatus ? RESTRICTED : code && code !== "unknown" ? recorded(code) : MISSING,
    allergies: input.canSeeCareInfo ? allergyField(input.allergies) : RESTRICTED,
    diet: !input.canSeeCareInfo ? RESTRICTED : isPlaceholderText(input.diet) ? MISSING : recorded((input.diet ?? "").trim()),
    fallRisk: !input.canSeeFallRisk ? RESTRICTED : input.fallRisk ? recorded(input.fallRisk) : MISSING,
    mobility: !input.canSeeCareInfo && !input.canSeeEvacuation ? RESTRICTED : mobility ? recorded(mobility) : MISSING,
    evacuation: !input.canSeeEvacuation
      ? RESTRICTED
      : evac
        ? recorded({ assistance: evac.assistance, label: EVACUATION_SHORT[evac.assistance], source: evac.source })
        : MISSING,
  };
}

type AssessmentLike = {
  assessmentType: string;
  status: string;
  fallRiskLevel?: FallRiskLevel;
  fallRiskScore?: number;
  completedDate?: string;
  _creationTime: number;
};

/** The most recent completed fall-risk assessment that has a level, or null. */
export function latestFallRisk(rows: AssessmentLike[]): FallRisk | null {
  const done = rows.filter((a) => a.assessmentType === "fall_risk" && a.status === "completed" && a.fallRiskLevel);
  done.sort((a, b) => (b.completedDate ?? "").localeCompare(a.completedDate ?? "") || b._creationTime - a._creationTime);
  const top = done[0];
  return top?.fallRiskLevel ? { level: top.fallRiskLevel, assessedOn: top.completedDate ?? null, score: top.fallRiskScore ?? null } : null;
}
