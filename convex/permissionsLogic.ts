import { v } from "convex/values";

// One place that says which role can do what. Defaults copy the role lists each page used
// before, so nothing changes until someone edits the grid in Settings.

export const ROLE_KEYS = [
  "corporate", "admin", "sales", "nursing", "billing", "maintenance", "front_desk", "cna",
  "med_tech", "dining", "housekeeper", "driver", "activities", "clinical", "marketing", "scheduling",
] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

export const ROLE_LABELS: Record<RoleKey, string> = {
  corporate: "Corporate", admin: "Admin", sales: "Sales", nursing: "Nursing", billing: "Billing",
  maintenance: "Maintenance", front_desk: "Front Desk", cna: "CNA", med_tech: "Med Tech", dining: "Dining",
  housekeeper: "Housekeeper", driver: "Driver", activities: "Activities", clinical: "Clinical",
  marketing: "Marketing", scheduling: "Scheduling",
};

export const LEVELS = ["none", "view", "edit", "manage"] as const;
export type Level = (typeof LEVELS)[number];
export const LEVEL_LABELS: Record<Level, string> = { none: "No access", view: "View", edit: "Edit", manage: "Manage" };
export const levelValidator = v.union(v.literal("none"), v.literal("view"), v.literal("edit"), v.literal("manage"));
export const roleValidator = v.union(...ROLE_KEYS.map((r) => v.literal(r)));

const RANK: Record<Level, number> = { none: 0, view: 1, edit: 2, manage: 3 };
export const atLeast = (have: Level, need: Level) => RANK[have] >= RANK[need];

type R = RoleKey;
type AreaDef = {
  key: string;
  label: string;
  group: string;
  /** What every role gets at minimum (e.g. any staff can see code status). */
  base: Level;
  /** Highest level that does something different in this area. */
  max: Level;
  /** What each level allows, shown in the grid. */
  means: Partial<Record<Level, string>>;
  /** Roles that start at each level above the base (a higher list wins). */
  view?: readonly R[];
  edit?: readonly R[];
  manage?: readonly R[];
};

// Shorthand for the role lists that repeat
const LEAD: readonly R[] = ["corporate", "admin"];
const NURSES: readonly R[] = ["corporate", "admin", "nursing", "clinical"];
const CARE: readonly R[] = [...NURSES, "cna", "med_tech"];
const MEDS: readonly R[] = [...NURSES, "med_tech"];

export const AREAS = [
  // ── Clinical
  { key: "clinical_dashboard", label: "Clinical Dashboard", group: "Clinical", base: "none", max: "view",
    means: { view: "See the clinical dashboard and resident flags" },
    view: ["admin", "nursing", "clinical", "cna", "corporate"] },
  { key: "assessments", label: "Assessments", group: "Clinical", base: "none", max: "edit",
    means: { edit: "See and complete resident assessments" },
    edit: ["admin", "nursing", "clinical", "cna", "corporate"] },
  { key: "clinical_notes", label: "Clinical Notes", group: "Clinical", base: "none", max: "edit",
    means: { edit: "Read and write clinical notes" },
    edit: ["admin", "nursing", "clinical", "cna"] },
  { key: "care_charting", label: "Care Charting", group: "Clinical", base: "none", max: "manage",
    means: { edit: "Chart care each shift", manage: "Change care tasks and review missed care" },
    edit: CARE, manage: NURSES },
  { key: "shift_handoff", label: "Shift Handoff", group: "Clinical", base: "none", max: "edit",
    means: { edit: "Read and write shift handoff notes" }, edit: CARE },
  { key: "care_partners", label: "Care Partners", group: "Clinical", base: "view", max: "manage",
    means: { view: "See home health, hospice, physicians and pharmacies, and who they serve", edit: "Link partners to residents", manage: "Add partners and change their details" },
    edit: [...NURSES, "med_tech", "front_desk"], manage: ["corporate", "admin", "nursing"] },
  { key: "clinical_reviews", label: "Clinical Reviews", group: "Clinical", base: "none", max: "edit",
    means: { view: "See review due dates", edit: "Record reviews" },
    view: CARE, edit: NURSES },
  { key: "state_assessments", label: "State Assessments", group: "Clinical", base: "none", max: "edit",
    means: { view: "See state assessments", edit: "Write and update drafts (a nurse still signs)" },
    view: CARE, edit: NURSES },
  { key: "service_plans", label: "Service Plans", group: "Clinical", base: "none", max: "manage",
    means: { edit: "See plans and log changes", manage: "Write and update service plans" },
    edit: CARE, manage: NURSES },
  { key: "infection_control", label: "Infection Control", group: "Clinical", base: "none", max: "manage",
    means: { edit: "See and log cases", manage: "Delete cases" },
    edit: ["corporate", "admin", "nursing", "clinical", "med_tech", "cna"], manage: NURSES },
  { key: "hospital_stays", label: "Hospital Stays", group: "Clinical", base: "none", max: "manage",
    means: { edit: "Send residents out and record returns", manage: "Delete entries" },
    edit: [...CARE, "front_desk"], manage: NURSES },
  { key: "hospital_return_checks", label: "Hospital Return Checklist", group: "Clinical", base: "none", max: "edit",
    means: { edit: "Complete the return-from-hospital checklist" }, edit: MEDS },
  { key: "incidents", label: "Incident Reports", group: "Clinical", base: "none", max: "manage",
    means: { edit: "See and file incident reports", manage: "Sign off investigations" },
    edit: ["admin", "corporate", "nursing", "clinical", "cna"], manage: ["admin", "corporate", "nursing"] },
  { key: "code_status", label: "Code Status", group: "Clinical", base: "view", max: "edit",
    means: { view: "See code status", edit: "Record and review code status forms" }, edit: NURSES },
  { key: "labs", label: "Lab Results", group: "Clinical", base: "none", max: "manage",
    means: { view: "See lab orders and results", edit: "Order labs and enter results", manage: "Review abnormal results" },
    view: CARE, edit: MEDS, manage: NURSES },
  { key: "call_lights", label: "Call Lights", group: "Clinical", base: "edit", max: "manage",
    means: { edit: "Start and answer calls", manage: "Delete answered calls" }, manage: NURSES },
  { key: "vaccines", label: "Vaccine Tracker", group: "Clinical", base: "none", max: "edit",
    means: { edit: "See and record resident vaccines" }, edit: MEDS },
  { key: "provider_handoff", label: "Provider Connection", group: "Clinical", base: "none", max: "edit",
    means: { edit: "Send resident summaries to providers, import their schedules and set patient IDs" }, edit: MEDS },
  { key: "discharge_notices", label: "Discharge Notices", group: "Clinical", base: "none", max: "edit",
    means: { edit: "See and issue discharge notices" }, edit: NURSES },
  { key: "evacuation", label: "Evacuation Roster", group: "Clinical", base: "view", max: "edit",
    means: { view: "See the roster", edit: "Change the help each resident needs" }, edit: MEDS },
  // ── Pharmacy
  { key: "pharmacy_orders", label: "Pharmacy Orders", group: "Pharmacy", base: "none", max: "edit",
    means: { edit: "See and work physician and pharmacy orders" }, edit: MEDS },
  { key: "med_oversight", label: "Medication Oversight", group: "Pharmacy", base: "none", max: "manage",
    means: { edit: "Fridge logs, PRN follow-ups and disposals", manage: "Review med errors and refusals" },
    edit: MEDS, manage: ["corporate", "nursing", "clinical"] },
  { key: "med_safety", label: "Med Safety", group: "Pharmacy", base: "none", max: "manage",
    means: { edit: "Controlled counts and med safety logs", manage: "Resolve count discrepancies" },
    edit: MEDS, manage: NURSES },
  { key: "chart_imports", label: "Chart Imports", group: "Pharmacy", base: "none", max: "manage",
    means: { edit: "Import paperwork into charts", manage: "Also apply medications and clinical details" },
    edit: [...MEDS, "front_desk", "sales"], manage: MEDS },
  // ── Dining
  { key: "dietitian", label: "Dietitian Consults & Menus", group: "Dining", base: "view", max: "edit",
    means: { view: "See consults and menu approvals", edit: "Record consults and dietitian approvals" },
    edit: ["corporate", "admin", "dining", "nursing", "clinical"] },
  { key: "kitchen_inspections", label: "Kitchen Inspections", group: "Dining", base: "view", max: "edit",
    means: { view: "See inspections and what's due", edit: "Record inspections and correct findings" },
    edit: ["corporate", "admin", "dining", "maintenance"] },
  // ── Operations
  { key: "supplies", label: "Supplies", group: "Operations", base: "none", max: "manage",
    means: { edit: "Count and receive supplies", manage: "Add, edit and remove supplies" },
    edit: ["corporate", "admin", "nursing", "maintenance", "cna", "med_tech", "housekeeper", "dining", "front_desk", "clinical"],
    manage: ["corporate", "admin", "nursing", "maintenance"] },
  { key: "walkthroughs", label: "Building Walkthroughs", group: "Operations", base: "none", max: "edit",
    means: { view: "See walkthrough results", edit: "Do walkthroughs and turn problems into work orders" },
    view: ["front_desk", "nursing", "clinical", "housekeeper", "dining"], edit: ["corporate", "admin", "maintenance"] },
  { key: "assets", label: "Asset Tagging", group: "Operations", base: "view", max: "manage",
    means: { view: "Look up tagged equipment", edit: "Log repairs and service on equipment", manage: "Add, edit and retire equipment" },
    edit: ["corporate", "admin", "maintenance", "housekeeper", "dining"], manage: ["corporate", "admin", "maintenance"] },
  { key: "apartments", label: "Apartments & Waitlist", group: "Operations", base: "view", max: "edit",
    means: { view: "See the apartment board", edit: "Change apartments, holds and the waitlist" },
    edit: ["corporate", "admin", "sales", "front_desk", "marketing"] },
  { key: "volunteers", label: "Volunteers", group: "Operations", base: "view", max: "manage",
    means: { view: "See volunteers", manage: "Add volunteers and approve checks and hours" },
    manage: ["corporate", "admin", "activities", "front_desk"] },
  { key: "front_desk_logs", label: "Visitor & Package Logs", group: "Operations", base: "edit", max: "manage",
    means: { edit: "Sign visitors in and log packages", manage: "Delete log entries" },
    manage: ["corporate", "admin", "front_desk"] },
  { key: "belongings", label: "Resident Belongings", group: "Operations", base: "edit", max: "manage",
    means: { edit: "Add items to the inventory", manage: "Remove items after sign-off" },
    manage: ["corporate", "admin", "front_desk"] },
  { key: "resident_council", label: "Resident Council", group: "Operations", base: "view", max: "manage",
    means: { view: "See meetings and concerns", manage: "Record meetings and work concerns" },
    manage: ["corporate", "admin", "activities", "front_desk", "nursing", "clinical"] },
  { key: "grievances", label: "Grievances", group: "Operations", base: "none", max: "manage",
    means: { edit: "Log a grievance", manage: "See and work all grievances" },
    edit: ["corporate", "admin", "nursing", "clinical", "front_desk", "sales", "med_tech", "cna"], manage: NURSES },
  // ── Staff
  { key: "time_clock", label: "Time Clock", group: "Staff", base: "edit", max: "manage",
    means: { edit: "Clock in and out", manage: "Review and approve timesheets" },
    manage: ["corporate", "admin", "scheduling"] },
  { key: "training", label: "Staff Training", group: "Staff", base: "view", max: "manage",
    means: { view: "See own training", manage: "Record and manage everyone's training" }, manage: NURSES },
  { key: "personnel_files", label: "Personnel Files", group: "Staff", base: "none", max: "edit",
    means: { edit: "File and open staff paperwork" }, edit: ["corporate", "admin", "nursing", "scheduling"] },
  { key: "recognition", label: "Staff Recognition", group: "Staff", base: "edit", max: "manage",
    means: { edit: "Give shout-outs", manage: "Hide or remove shout-outs" }, manage: LEAD },
  // ── Administrative
  { key: "billing", label: "Billing & Charges", group: "Administrative", base: "none", max: "manage",
    means: { edit: "Post charges to residents", manage: "Prices, invoices, payments and voids" },
    edit: ["corporate", "admin", "billing", "nursing", "clinical", "med_tech", "cna", "front_desk", "dining", "maintenance", "housekeeper", "driver", "activities", "scheduling"],
    manage: ["corporate", "admin", "billing"] },
  { key: "trust_accounts", label: "Trust Accounts", group: "Administrative", base: "none", max: "manage",
    means: { edit: "Record deposits and withdrawals", manage: "Void entries" },
    edit: ["corporate", "admin", "billing", "front_desk"], manage: LEAD },
  { key: "scan_inbox", label: "Scan Inbox", group: "Administrative", base: "none", max: "manage",
    means: { edit: "File scanned paperwork", manage: "Connect the printer and fax" },
    edit: ["corporate", "admin", "nursing", "clinical", "scheduling", "front_desk"], manage: LEAD },
  { key: "compliance", label: "Compliance Checklist", group: "Administrative", base: "edit", max: "manage",
    means: { edit: "Complete checklist items", manage: "Change the checklist and undo others' sign-offs" }, manage: LEAD },
  { key: "quality_assurance", label: "Quality Assurance", group: "Administrative", base: "none", max: "manage",
    means: { edit: "Record QA meetings", manage: "Sign the quarterly review and delete records" },
    edit: NURSES, manage: LEAD },
  { key: "survey_reports", label: "Survey Reports", group: "Administrative", base: "none", max: "manage",
    means: { edit: "Build survey binders", manage: "Also see the audit trail report" },
    edit: NURSES, manage: LEAD },
  { key: "data_health", label: "Data Health", group: "Administrative", base: "none", max: "edit",
    means: { edit: "See and fix data problems" }, edit: NURSES },
  { key: "sales_insights", label: "Sales Insights", group: "Administrative", base: "none", max: "view",
    means: { view: "See sales insights and lead scores" }, view: ["corporate", "admin", "sales", "marketing"] },
  { key: "integrations", label: "Software Connections", group: "Administrative", base: "none", max: "manage",
    means: { view: "See connection status and the sync log", manage: "Set up and switch connections on or off" },
    view: ["corporate", "admin", "billing"], manage: LEAD },
  { key: "ai_assistant", label: "Staff Assistant (Claude)", group: "Administrative", base: "none", max: "edit",
    means: { edit: "Ask the AI assistant about residents, schedules and how to use the app" }, edit: ROLE_KEYS },
  { key: "leadership", label: "Leadership & Emergency Contacts", group: "Administrative", base: "view", max: "manage",
    means: { view: "See who is in charge and the emergency call list", manage: "Designate an acting administrator and edit the call list" },
    manage: LEAD },
  { key: "policies", label: "Handbook & Policies", group: "Staff", base: "view", max: "manage",
    means: { view: "Read and acknowledge policies", manage: "Publish policies and see who hasn't acknowledged" },
    manage: LEAD },
  { key: "records_archive", label: "Records Retention Archive", group: "Administrative", base: "none", max: "edit",
    means: { edit: "See former staff and discharged residents and export their full records" }, edit: LEAD },
  // ── Sales & Marketing
  { key: "placement_agencies", label: "Placement Agencies", group: "Sales & Marketing", base: "none", max: "manage",
    means: { view: "See agencies, referrals and fees owed", edit: "Link referrals to an agency and mark fees paid", manage: "Add agencies and change fee terms" },
    view: ["billing"], edit: ["sales", "marketing"], manage: LEAD },
] as const satisfies readonly AreaDef[];

export type AreaKey = (typeof AREAS)[number]["key"];
export const areaValidator = v.union(...AREAS.map((a) => v.literal(a.key)));

const BY_KEY = new Map<string, AreaDef>(AREAS.map((a) => [a.key, a]));
export const areaDef = (key: AreaKey): AreaDef => BY_KEY.get(key)!;

/**
 * The levels a role can be given in an area: from the area's base up to its max, skipping any
 * level that does nothing different there (e.g. "View" where reading already needs Edit).
 */
export function choicesFor(area: AreaKey): Level[] {
  const a = areaDef(area);
  return LEVELS.filter(
    (l) => RANK[l] >= RANK[a.base] && RANK[l] <= RANK[a.max] && (l === a.base || l === "none" || !!a.means[l]),
  );
}

/** What a role gets before anyone edits the grid. */
export function defaultLevel(role: RoleKey, area: AreaKey): Level {
  const a = areaDef(area);
  if (a.manage?.includes(role)) return "manage";
  if (a.edit?.includes(role)) return "edit";
  if (a.view?.includes(role)) return "view";
  return a.base;
}

/** Keeps a saved level inside what the area allows, rounding down to the nearest real choice. */
export function clampLevel(area: AreaKey, level: Level): Level {
  const choices = choicesFor(area);
  const fit = choices.filter((c) => RANK[c] <= RANK[level]);
  return fit.length ? fit[fit.length - 1] : choices[0];
}

type Saved = { area: string; level: Level };

/** Every area's level for one role: saved choice, else the default. */
export function effectiveLevels(role: RoleKey, saved: Saved[]): Record<AreaKey, Level> {
  const map = new Map(saved.map((s) => [s.area, s.level]));
  return Object.fromEntries(
    AREAS.map((a) => {
      const own = map.get(a.key);
      return [a.key, own ? clampLevel(a.key, own) : defaultLevel(role, a.key)];
    }),
  ) as Record<AreaKey, Level>;
}

/** A personal override counts until its end time passes (no end time = until removed). */
export const isOverrideActive = (expiresAt: string | undefined, nowIso: string) => !expiresAt || expiresAt > nowIso;

export const REASON_MAX = 200;

/** Corporate's row is fixed so nobody can lock the company out. Corporate edits the rest; admins can't edit Admin. */
export function canEditRole(editor: string | undefined, target: RoleKey): boolean {
  if (target === "corporate") return false;
  if (editor === "corporate") return true;
  if (editor === "admin") return target !== "admin";
  return false;
}
