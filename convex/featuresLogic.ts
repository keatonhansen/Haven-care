import { v } from "convex/values";

// The optional sections a community can turn off. Core records (residents, staff, tasks,
// settings) are always on. Shared by the backend guard, the sidebar and the settings page.

export const FEATURES = [
  { key: "outside_appointments", label: "Outside Appointments", group: "Clinical", routes: ["/outside-appointments"], description: "Doctor visits and rides to appointments outside the building" },
  { key: "call_lights", label: "Call Lights", group: "Clinical", routes: ["/call-lights"], description: "Resident call log and response times" },
  { key: "vaccines", label: "Vaccine Tracker", group: "Clinical", routes: ["/vaccines"], description: "Resident flu, COVID and TB records" },
  { key: "labs", label: "Lab Results", group: "Clinical", routes: ["/labs"], description: "Lab orders, results and abnormal-result follow-up" },
  { key: "care_partners", label: "Care Partners", group: "Clinical", routes: ["/care-partners"], description: "Home health, hospice, physicians, pharmacies and therapy, linked to the residents they serve" },
  { key: "transportation", label: "Transportation", group: "Activities", routes: ["/transportation"], description: "Ride requests and the driver schedule" },
  { key: "volunteers", label: "Volunteers", group: "Activities", routes: ["/volunteers", "/volunteer"], description: "Volunteer sign-ups, background checks and hours, including the public sign-up page" },
  { key: "campaigns", label: "Campaigns", group: "CRM", routes: ["/campaigns"], description: "Marketing campaigns and budgets" },
  { key: "placement_agencies", label: "Placement Agencies", group: "CRM", routes: ["/placement-agencies"], description: "Referral agencies, their fee terms and the move-ins they send" },
  { key: "dining", label: "Dining", group: "Dining", routes: ["/dining"], description: "Menus, meal service and diet orders" },
  { key: "pest_control", label: "Pest Control", group: "Maintenance", routes: ["/pest-control"], description: "Pest providers and treatment visits" },
  { key: "vehicles", label: "Vehicles", group: "Maintenance", routes: ["/vehicles"], description: "Community vans, inspections and mileage" },
  { key: "maintenance_budget", label: "Maintenance Budget", group: "Maintenance", routes: ["/maintenance-budget"], description: "Monthly maintenance spending" },
  { key: "evacuation_roster", label: "Evacuation Roster", group: "Maintenance", routes: ["/evacuation-roster"], description: "Emergency roster of residents and the help they need" },
  { key: "visitors", label: "Visitor Log", group: "Front Desk", routes: ["/visitors", "/visit"], description: "Visitor sign-in, including the lobby kiosk and the public check-in page" },
  { key: "packages", label: "Packages & Mail", group: "Front Desk", routes: ["/packages"], description: "Resident package and mail tracking" },
  { key: "resident_council", label: "Resident Council", group: "Front Desk", routes: ["/resident-council"], description: "Council meetings, minutes and concerns" },
  { key: "raise_tracker", label: "RaiseTracker", group: "Staff", routes: ["/raise-tracker"], description: "Staff reviews and raises" },
  { key: "recognition", label: "Staff Recognition", group: "Staff", routes: ["/recognition"], description: "Staff shout-outs and the monthly highlights board" },
  { key: "trust_accounts", label: "Trust Accounts", group: "Administrative", routes: ["/trust-accounts"], description: "Resident personal funds held by the community" },
] as const satisfies readonly { key: string; label: string; group: string; routes: readonly string[]; description: string }[];

export type FeatureKey = (typeof FEATURES)[number]["key"];
export const FEATURE_KEYS = FEATURES.map((f) => f.key) as FeatureKey[];
export const featureValidator = v.union(...FEATURES.map((f) => v.literal(f.key)));

const BY_KEY = new Map<string, (typeof FEATURES)[number]>(FEATURES.map((f) => [f.key, f]));
export const featureLabel = (key: FeatureKey) => BY_KEY.get(key)?.label ?? key;

/** The section a page belongs to, or null for always-on pages. */
export function featureForPath(path: string): FeatureKey | null {
  for (const f of FEATURES) {
    if (f.routes.some((r) => path === r || path.startsWith(`${r}/`))) return f.key;
  }
  return null;
}

type Setting = { feature: string; enabled: boolean };

/** Community choice wins, then the company default, then on. */
export function effectiveFeatures(companyDefaults: Setting[], communityOverrides: Setting[]): Record<FeatureKey, boolean> {
  const company = new Map(companyDefaults.map((s) => [s.feature, s.enabled]));
  const community = new Map(communityOverrides.map((s) => [s.feature, s.enabled]));
  return Object.fromEntries(FEATURE_KEYS.map((k) => [k, community.get(k) ?? company.get(k) ?? true])) as Record<FeatureKey, boolean>;
}
