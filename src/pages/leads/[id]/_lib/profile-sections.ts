// The five profile tabs and the sections inside each. Section keys keep the old tab names
// (e.g. "medications", "poa") so every existing `?tab=` link still opens the right place.

export type GroupKey = "overview" | "care" | "contacts" | "documents" | "history";

export type SectionKey =
  | "overview" | "welcome" | "life_story" | "services" | "tasks" | "onboarding" | "belongings"
  | "care_plans" | "service_plan" | "medications" | "medical" | "assessments" | "vitals" | "vaccines"
  | "dining" | "appointments" | "incidents"
  | "poa" | "emergency" | "family" | "insurance" | "billing" | "trust"
  | "documents" | "signatures" | "recordings" | "ecp"
  | "notes" | "clinical_notes" | "moves" | "move_out" | "audit";

/** What decides whether a section exists for this resident and viewer. */
export type SectionContext = {
  stage: "inquiry" | "tour" | "application" | "approved" | "moved_in" | "moved_out";
  vaccinesOn: boolean;
  trustOn: boolean;
  /** Admin and corporate only, same as the Audit Log page */
  canSeeAudit: boolean;
};

type SectionDef = { key: SectionKey; label: string; group: GroupKey; when?: (c: SectionContext) => boolean };

export const GROUPS: { key: GroupKey; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "care", label: "Care" },
  { key: "contacts", label: "Family & contacts" },
  { key: "documents", label: "Documents" },
  { key: "history", label: "History" },
];

const residentSoon = (c: SectionContext) => c.stage === "approved" || c.stage === "moved_in" || c.stage === "moved_out";
const living = (c: SectionContext) => c.stage === "moved_in";
const hasMoved = (c: SectionContext) => c.stage === "moved_in" || c.stage === "moved_out";

export const SECTIONS: SectionDef[] = [
  { key: "overview", label: "Summary", group: "overview" },
  { key: "welcome", label: "Welcome info", group: "overview" },
  { key: "life_story", label: "Life story", group: "overview", when: residentSoon },
  { key: "services", label: "Services", group: "overview" },
  { key: "tasks", label: "Tasks", group: "overview" },
  { key: "onboarding", label: "Onboarding", group: "overview" },
  { key: "belongings", label: "Belongings", group: "overview", when: residentSoon },

  { key: "care_plans", label: "Care plans", group: "care", when: living },
  { key: "service_plan", label: "Service plan", group: "care", when: living },
  { key: "medications", label: "Medications", group: "care", when: living },
  { key: "medical", label: "Medical & code status", group: "care" },
  { key: "assessments", label: "Assessments", group: "care" },
  { key: "vitals", label: "Vitals", group: "care", when: living },
  { key: "vaccines", label: "Vaccines", group: "care", when: (c) => living(c) && c.vaccinesOn },
  { key: "dining", label: "Diet & dining", group: "care", when: living },
  { key: "appointments", label: "Appointments", group: "care" },
  { key: "incidents", label: "Incidents", group: "care" },

  { key: "poa", label: "POA & responsible party", group: "contacts" },
  { key: "emergency", label: "Emergency contacts", group: "contacts" },
  { key: "family", label: "Family portal", group: "contacts" },
  { key: "insurance", label: "Insurance", group: "contacts" },
  { key: "billing", label: "Billing", group: "contacts" },
  { key: "trust", label: "Personal funds", group: "contacts", when: (c) => c.trustOn },

  { key: "documents", label: "Documents", group: "documents" },
  { key: "signatures", label: "Signatures", group: "documents" },
  { key: "recordings", label: "Recordings", group: "documents" },
  { key: "ecp", label: "ECP export", group: "documents", when: living },

  { key: "notes", label: "Notes & activity", group: "history" },
  { key: "clinical_notes", label: "Clinical notes", group: "history" },
  { key: "moves", label: "Moves", group: "history" },
  { key: "move_out", label: "Move-out", group: "history", when: hasMoved },
  { key: "audit", label: "Audit log", group: "history", when: (c) => c.canSeeAudit },
];

/** Old tab names that were renamed. Everything else kept its name. */
const ALIASES: Record<string, SectionKey> = { profile: "overview", activity: "notes", audit_log: "audit" };

const BY_KEY = new Map(SECTIONS.map((s) => [s.key, s]));
const GROUP_KEYS = new Set<string>(GROUPS.map((g) => g.key));

export function availableSections(ctx: SectionContext): SectionDef[] {
  return SECTIONS.filter((s) => !s.when || s.when(ctx));
}

export function sectionsInGroup(group: GroupKey, ctx: SectionContext): SectionDef[] {
  return availableSections(ctx).filter((s) => s.group === group);
}

export function groupOf(key: SectionKey): GroupKey {
  return BY_KEY.get(key)?.group ?? "overview";
}

/**
 * Turns whatever is in `?tab=` into a section this person can open. Accepts old tab names,
 * renamed ones and group names ("care" opens its first section). A section that doesn't apply
 * to this resident (e.g. medications for a prospect) falls back to its tab's first section,
 * then to the Overview, so a link never lands on a blank page.
 */
export function resolveSection(raw: string | null | undefined, ctx: SectionContext): SectionKey {
  const available = availableSections(ctx);
  const has = (k: SectionKey) => available.some((s) => s.key === k);
  if (!raw) return "overview";
  if (GROUP_KEYS.has(raw)) return available.find((s) => s.group === raw)?.key ?? "overview";
  const key = ALIASES[raw] ?? (BY_KEY.has(raw as SectionKey) ? (raw as SectionKey) : null);
  if (!key) return "overview";
  if (has(key)) return key;
  return available.find((s) => s.group === groupOf(key))?.key ?? "overview";
}
