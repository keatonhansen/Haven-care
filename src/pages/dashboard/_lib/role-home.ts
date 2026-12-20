import { navItemFor, type NavItem } from "@/pages/_lib/nav-items.ts";
import type { RoleKey } from "@/convex/permissionsLogic.ts";

export type CardKey =
  | "occupancy" | "leads" | "dining" | "meds" | "workOrders" | "tasks" | "messages" | "incidents" | "signatures";
export type AlertKey = "incidents" | "workOrders" | "tasks";

type RoleHome = {
  /** Suggested shortcuts until the person stars their own pages. */
  shortcuts: string[];
  /** Stat cards, most important first. */
  cards: CardKey[];
  alerts: AlertKey[];
};

const ALL_CARDS: CardKey[] = ["occupancy", "leads", "dining", "meds", "workOrders", "tasks", "messages", "incidents", "signatures"];
const ALL_ALERTS: AlertKey[] = ["incidents", "workOrders", "tasks"];

const NURSE_HOME: RoleHome = {
  shortcuts: ["/clinical", "/medications", "/care-charting", "/shift-handoff", "/incidents", "/pharmacy-orders", "/call-lights", "/residents"],
  cards: ["meds", "incidents", "tasks", "messages", "occupancy", "dining", "signatures"],
  alerts: ["incidents", "tasks"],
};
const CAREGIVER_HOME: RoleHome = {
  shortcuts: ["/care-charting", "/call-lights", "/shift-handoff", "/medications", "/incidents", "/time-clock", "/residents"],
  cards: ["meds", "tasks", "incidents", "messages", "dining"],
  alerts: ["incidents", "tasks"],
};
const SALES_HOME: RoleHome = {
  shortcuts: ["/pipeline", "/sales-insights", "/census", "/calendar", "/campaigns", "/move-in-workflow", "/lost-leads"],
  cards: ["leads", "occupancy", "tasks", "messages", "signatures"],
  alerts: ["tasks"],
};
const MAINTENANCE_HOME: RoleHome = {
  shortcuts: ["/work-orders", "/walkthroughs", "/assets", "/maintenance-schedule", "/turnover", "/supplies", "/building-safety", "/vehicles"],
  cards: ["workOrders", "tasks", "messages", "occupancy"],
  alerts: ["workOrders", "tasks"],
};

export const ROLE_HOME: Record<RoleKey, RoleHome> = {
  corporate: { shortcuts: ["/analytics", "/census", "/compliance", "/billing", "/quality-assurance", "/data-health", "/audit-log"], cards: ALL_CARDS, alerts: ALL_ALERTS },
  admin: { shortcuts: ["/census", "/compliance", "/walkthroughs", "/staff", "/billing", "/incidents", "/announcements", "/settings"], cards: ALL_CARDS, alerts: ALL_ALERTS },
  nursing: NURSE_HOME,
  clinical: NURSE_HOME,
  med_tech: { ...CAREGIVER_HOME, shortcuts: ["/medications", "/med-safety", "/pharmacy-orders", "/care-charting", "/call-lights", "/shift-handoff", "/vaccines"] },
  cna: CAREGIVER_HOME,
  sales: SALES_HOME,
  marketing: SALES_HOME,
  billing: {
    shortcuts: ["/billing", "/trust-accounts", "/reports", "/residents", "/documents", "/ecp-export"],
    cards: ["occupancy", "signatures", "tasks", "messages"],
    alerts: ["tasks"],
  },
  maintenance: MAINTENANCE_HOME,
  housekeeper: { ...MAINTENANCE_HOME, shortcuts: ["/housekeeping", "/work-orders", "/turnover", "/supplies", "/time-clock"] },
  front_desk: {
    shortcuts: ["/front-desk", "/visitors", "/packages", "/scan-inbox", "/calendar", "/hospital-stays", "/resident-council"],
    cards: ["tasks", "messages", "occupancy", "signatures", "workOrders"],
    alerts: ["workOrders", "tasks"],
  },
  dining: {
    shortcuts: ["/dining", "/supplies", "/residents", "/time-clock", "/calendar"],
    cards: ["dining", "tasks", "messages", "occupancy"],
    alerts: ["tasks"],
  },
  driver: {
    shortcuts: ["/transportation", "/outside-appointments", "/vehicles", "/calendar", "/time-clock"],
    cards: ["tasks", "messages"],
    alerts: ["tasks"],
  },
  activities: {
    shortcuts: ["/activities", "/volunteers", "/resident-council", "/transportation", "/calendar", "/residents"],
    cards: ["tasks", "messages", "occupancy", "dining"],
    alerts: ["tasks"],
  },
  scheduling: {
    shortcuts: ["/scheduling", "/time-clock", "/staff", "/training", "/onboarding", "/hr"],
    cards: ["tasks", "messages", "signatures"],
    alerts: ["tasks"],
  },
};

/** Home settings for a role; unknown or missing roles get the general staff view. */
export const homeFor = (role: string | undefined): RoleHome =>
  role && role in ROLE_HOME ? ROLE_HOME[role as RoleKey] : { shortcuts: ["/tasks", "/calendar", "/messages", "/time-clock"], cards: ["tasks", "messages"], alerts: ["tasks"] };

/** The page each stat card opens, so a card is hidden when its page is. */
export const CARD_PATH: Record<CardKey, string> = {
  occupancy: "/census", leads: "/pipeline", dining: "/dining", meds: "/medications", workOrders: "/work-orders",
  tasks: "/tasks", messages: "/messages", incidents: "/incidents", signatures: "/documents",
};
export const ALERT_PATH: Record<AlertKey, string> = { incidents: "/incidents", workOrders: "/work-orders", tasks: "/tasks" };

/** Turns paths into menu items, dropping any the person can't open. */
export function shortcutItems(paths: string[], canOpen: (i: NavItem) => boolean, max = 8): NavItem[] {
  return paths.map(navItemFor).filter((i): i is NavItem => !!i && canOpen(i)).slice(0, max);
}
