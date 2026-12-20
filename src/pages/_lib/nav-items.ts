import type { LucideIcon } from "lucide-react";
import type { AreaKey, Level } from "@/convex/permissionsLogic.ts";
import { SOCIAL_MEDIA_ROLES } from "@/convex/socialMediaLogic.ts";
import { DIETETICS_ROLES } from "@/convex/dieteticsAdvisorLogic.ts";
import {
  Share2, HardHat, Salad,
  Activity, ArrowLeftRight, BarChart, BarChart2, BedDouble, BellRing, Biohazard, BookOpen, Bot, Bug, CalendarCheck, CalendarHeart, Car, Building2, Bus, CalendarDays, ChevronRight,
  ClipboardCheck, ClipboardList, ClipboardPen, ClipboardPlus, Clock, ConciergeBell, CreditCard, Crown, Database, FileStack, FileText, Flame, FlaskConical, Footprints, GraduationCap, HandHeart, Headset, Heart, HeartPulse, Hospital, Inbox,
  KeyRound, LayoutDashboard, LifeBuoy, Lightbulb, LogOut, Megaphone, MessageSquare, Package, Bell, Pill, Receipt, Scale, Settings, Shield, ShieldAlert,
  ShieldCheck, Sparkles, SquareCheckBig, Stethoscope, Sun, Syringe, Tag, ThumbsUp, TrendingUp, Trophy, UserCheck, UserCog, UsersRound,
  UtensilsCrossed, WandSparkles, Wrench, XCircle, PiggyBank, ListChecks, BookUser, PackageOpen, Landmark, HeartHandshake, Siren, PartyPopper, Handshake, BriefcaseMedical, BriefcaseBusiness,
} from "lucide-react";

export type NavBadge = "messages" | "announcements" | "notifications" | "familyMessages" | "dataHealth";
/** Who can open a page: a permission area and level, or a fixed role list for pages not in the editor yet. */
export type NavNeed = { area: AreaKey; level: Level } | { roles: readonly string[] };
export type NavItem = { to: string; label: string; icon: LucideIcon; exact?: boolean; badge?: NavBadge; needs?: NavNeed };
export type NavGroup = { id: string; label: string; icon: LucideIcon; items: NavItem[] };

// Pages whose server checks are still fixed role lists (kept in step with convex/analytics.ts, ecp.ts, auditLog.ts)
const ANALYTICS_ROLES = ["admin", "corporate", "sales", "billing", "clinical", "marketing"] as const;
const ECP_ROLES = ["admin", "nursing", "billing", "clinical", "sales"] as const;
const LEADERSHIP = ["admin", "corporate"] as const;
// Kept in step with convex/maintenanceAccess.ts
const MAINTENANCE_EDITORS = ["admin", "corporate", "maintenance"] as const;

/** Always visible above the categories. Kept for older callers; every page now lives in a group. */
export const PINNED_ITEMS: NavItem[] = [];

// Six groups, in the order a shift works through them. Every page keeps its path, so feature
// switches, permissions, stars and deep links are unchanged.
export const NAV_GROUPS: NavGroup[] = [
  {
    id: "today", label: "Today", icon: Sun, items: [
      { to: "/", label: "Dashboard", icon: LayoutDashboard, exact: true },
      { to: "/shift-handoff", label: "Shift Handoff", icon: ClipboardPen, needs: { area: "shift_handoff", level: "edit" } },
      { to: "/notifications", label: "Smart Alerts", icon: Bell, badge: "notifications" },
      { to: "/calendar", label: "Schedule", icon: CalendarDays },
      { to: "/tasks", label: "Tasks", icon: SquareCheckBig },
      { to: "/call-lights", label: "Call Lights", icon: BellRing },
      { to: "/assistant", label: "Staff Assistant", icon: Bot, needs: { area: "ai_assistant", level: "edit" } },
      { to: "/customer-service", label: "Customer Service", icon: Headset },
      { to: "/billing-help", label: "Billing & Account Help", icon: CreditCard },
      { to: "/tech-support", label: "Tech Support", icon: LifeBuoy },
      { to: "/future-teller", label: "Future Teller", icon: WandSparkles },
    ],
  },
  {
    id: "residents", label: "Residents", icon: UserCheck, items: [
      { to: "/residents", label: "Residents Directory", icon: UserCheck },
      { to: "/move-in-workflow", label: "Move-In Workflow", icon: ArrowLeftRight },
      { to: "/move-out", label: "Move-Out Workflow", icon: LogOut },
      { to: "/census", label: "Apartments & Waitlist", icon: BedDouble },
      { to: "/family-portal", label: "Family Portal", icon: Heart },
      { to: "/family-messaging", label: "Family Messaging", icon: MessageSquare, badge: "familyMessages" },
      { to: "/family-feedback", label: "Family Feedback", icon: ThumbsUp },
    ],
  },
  {
    id: "clinical", label: "Care & Clinical", icon: Stethoscope, items: [
      { to: "/medications", label: "Med Pass / eMAR", icon: Pill },
      { to: "/care-charting", label: "Care Plans & Charting", icon: HandHeart, needs: { area: "care_charting", level: "edit" } },
      { to: "/clinical", label: "Vitals & Assessments", icon: Stethoscope, needs: { area: "clinical_dashboard", level: "view" } },
      { to: "/labs", label: "Labs", icon: FlaskConical, needs: { area: "labs", level: "view" } },
      { to: "/incidents", label: "Incidents", icon: ShieldAlert, needs: { area: "incidents", level: "edit" } },
      { to: "/outside-appointments", label: "Outside Appointments", icon: CalendarHeart },
      { to: "/care-partners", label: "Care Partners", icon: BriefcaseMedical, needs: { area: "care_partners", level: "view" } },
      { to: "/code-status", label: "Code Status", icon: HeartPulse },
      { to: "/pharmacy-orders", label: "Pharmacy Orders", icon: ClipboardPlus, needs: { area: "pharmacy_orders", level: "edit" } },
      { to: "/med-safety", label: "Med Safety", icon: ShieldCheck, needs: { area: "med_safety", level: "edit" } },
      { to: "/vaccines", label: "Vaccine Tracker", icon: Syringe, needs: { area: "vaccines", level: "edit" } },
      { to: "/infection-control", label: "Infection Control", icon: Biohazard, needs: { area: "infection_control", level: "edit" } },
      { to: "/hospital-stays", label: "Hospital Stays", icon: Hospital, needs: { area: "hospital_stays", level: "edit" } },
    ],
  },
  {
    id: "crm", label: "CRM & Growth", icon: TrendingUp, items: [
      { to: "/pipeline", label: "Leads Pipeline", icon: ChevronRight },
      { to: "/placement-agencies", label: "Placement Agencies", icon: Handshake, needs: { area: "placement_agencies", level: "view" } },
      { to: "/analytics", label: "Occupancy Forecast", icon: BarChart2, needs: { roles: ANALYTICS_ROLES } },
      { to: "/reports", label: "Reports & Exports", icon: BarChart },
      { to: "/sales-insights", label: "Sales Insights", icon: TrendingUp, needs: { area: "sales_insights", level: "view" } },
      { to: "/campaigns", label: "Campaigns", icon: Megaphone },
      { to: "/social-media", label: "Social Media", icon: Share2, needs: { roles: SOCIAL_MEDIA_ROLES } },
      { to: "/lost-leads", label: "Lost Leads", icon: XCircle },
    ],
  },
  {
    id: "operations", label: "Operations", icon: Wrench, items: [
      { to: "/work-orders", label: "Work Orders", icon: Wrench },
      { to: "/vendors", label: "Vendors", icon: Building2 },
      { to: "/maintenance", label: "Maintenance", icon: ClipboardCheck },
      { to: "/evacuation-roster", label: "Evacuation Roster", icon: Siren },
      { to: "/dining", label: "Dining", icon: UtensilsCrossed },
      { to: "/dietary-advisor", label: "Dietary Advisor", icon: Salad, needs: { roles: DIETETICS_ROLES } },
      { to: "/housekeeping", label: "Housekeeping & Laundry", icon: Sparkles },
      { to: "/transportation", label: "Transportation", icon: Bus },
      { to: "/activities", label: "Activities & Events", icon: Activity },
      { to: "/walkthroughs", label: "Walkthroughs", icon: Footprints, needs: { area: "walkthroughs", level: "view" } },
      { to: "/maintenance-schedule", label: "PM Schedule", icon: CalendarCheck },
      { to: "/maintenance-supervisor", label: "Maintenance Supervisor", icon: HardHat, needs: { roles: MAINTENANCE_EDITORS } },
      { to: "/turnover", label: "Unit Turnover", icon: ListChecks },
      { to: "/assets", label: "Asset Tags", icon: Tag, needs: { area: "assets", level: "view" } },
      { to: "/supplies", label: "Supplies", icon: Package, needs: { area: "supplies", level: "edit" } },
      { to: "/building-safety", label: "Building Safety", icon: Flame },
      { to: "/pest-control", label: "Pest Control", icon: Bug },
      { to: "/vehicles", label: "Vehicles", icon: Car },
      { to: "/maintenance-budget", label: "Maintenance Budget", icon: PiggyBank },
      { to: "/front-desk", label: "Front Desk", icon: ConciergeBell },
      { to: "/visitors", label: "Visitor Log", icon: BookUser },
      { to: "/packages", label: "Packages & Mail", icon: PackageOpen },
      { to: "/resident-council", label: "Resident Council", icon: Landmark },
    ],
  },
  {
    id: "admin", label: "People & Admin", icon: UsersRound, items: [
      { to: "/staff", label: "Staff Directory", icon: UsersRound },
      { to: "/scheduling", label: "Shifts", icon: CalendarDays },
      { to: "/time-clock", label: "Time Clock", icon: Clock },
      { to: "/hr", label: "HR Self-Service", icon: UserCog },
      { to: "/hr-assistant", label: "HR Assistant", icon: BriefcaseBusiness, needs: { roles: LEADERSHIP } },
      { to: "/volunteers", label: "Volunteers", icon: HeartHandshake },
      { to: "/recognition", label: "Recognition", icon: PartyPopper },
      { to: "/messages", label: "Messages", icon: MessageSquare, badge: "messages" },
      { to: "/announcements", label: "Announcements", icon: Megaphone, badge: "announcements" },
      { to: "/settings/permissions", label: "Role Permissions", icon: KeyRound, needs: { roles: LEADERSHIP } },
      { to: "/compliance", label: "Compliance", icon: ShieldAlert },
      { to: "/audit-log", label: "Audit Log", icon: Shield, needs: { roles: LEADERSHIP } },
      { to: "/improvement-research", label: "Improvement Research", icon: Lightbulb, needs: { roles: LEADERSHIP } },
      { to: "/regulation-watch", label: "Regulation Watch", icon: Scale, needs: { roles: LEADERSHIP } },
      { to: "/resident-checks", label: "Resident Checks", icon: UserCheck, needs: { roles: LEADERSHIP } },
      { to: "/surveyor-research", label: "Surveyor Research", icon: Landmark, needs: { roles: LEADERSHIP } },
      { to: "/quality-assurance", label: "Quality Assurance", icon: ClipboardCheck, needs: { area: "quality_assurance", level: "edit" } },
      { to: "/survey-reports", label: "Survey Reports", icon: FileStack, needs: { area: "survey_reports", level: "edit" } },
      { to: "/data-health", label: "Data Health", icon: ShieldCheck, badge: "dataHealth", needs: { area: "data_health", level: "edit" } },
      { to: "/training", label: "Staff Training", icon: GraduationCap },
      { to: "/policies", label: "Handbook & Policies", icon: BookOpen },
      { to: "/onboarding", label: "Onboarding", icon: ClipboardList },
      { to: "/raise-tracker", label: "RaiseTracker", icon: Trophy },
      { to: "/leadership", label: "Leadership", icon: Crown },
      { to: "/billing", label: "Billing", icon: Receipt, needs: { area: "billing", level: "manage" } },
      { to: "/trust-accounts", label: "Trust Accounts", icon: PiggyBank, needs: { area: "trust_accounts", level: "edit" } },
      { to: "/documents", label: "Documents", icon: FileText },
      { to: "/scan-inbox", label: "Scan Inbox", icon: Inbox, needs: { area: "scan_inbox", level: "edit" } },
      { to: "/forms", label: "Custom Forms", icon: ClipboardList },
      { to: "/ecp-export", label: "ECP Export", icon: Database, needs: { roles: ECP_ROLES } },
      { to: "/settings", label: "Settings", icon: Settings, exact: true },
    ],
  },
];

/** The group whose page is open, so it starts expanded. Longest match wins (/settings vs /settings/permissions). */
export function groupForPath(path: string): string | null {
  const match = (to: string) => path === to || (to !== "/" && path.startsWith(`${to}/`));
  let best: { id: string; len: number } | null = null;
  for (const g of NAV_GROUPS) {
    for (const i of g.items) if (match(i.to) && (!best || i.to.length > best.len)) best = { id: g.id, len: i.to.length };
  }
  return best?.id ?? null;
}

/** Every page in the menu, for looking up favorites and shortcuts by path. */
export const ALL_NAV_ITEMS: NavItem[] = [...PINNED_ITEMS, ...NAV_GROUPS.flatMap((g) => g.items)];
export const navItemFor = (path: string) => ALL_NAV_ITEMS.find((i) => i.to === path);
