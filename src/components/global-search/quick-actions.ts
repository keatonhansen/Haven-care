import type { LucideIcon } from "lucide-react";
import {
  BellRing, BookUser, Clock, ListPlus, Megaphone, PackageOpen, PartyPopper, Pill, ShieldAlert, UserPlus, Wrench,
} from "lucide-react";

/**
 * Things people do often, reachable from the search box. `page` is the menu page the action
 * lives on, so the action only shows when that page is open to the person. `to` adds
 * `?new=...` which the page reads to open its form straight away.
 */
export type QuickAction = {
  id: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  page: string;
  to: string;
  keywords: string[];
};

export const QUICK_ACTIONS: QuickAction[] = [
  { id: "fall", label: "Log a fall", hint: "Incident report", icon: ShieldAlert, page: "/incidents", to: "/incidents?new=fall", keywords: ["fall", "fell", "found on floor", "incident"] },
  { id: "incident", label: "Log an incident", hint: "Incident report", icon: ShieldAlert, page: "/incidents", to: "/incidents?new=1", keywords: ["incident", "injury", "report", "elopement", "behavior"] },
  { id: "shoutout", label: "Give a shout-out", hint: "Staff recognition", icon: PartyPopper, page: "/recognition", to: "/recognition?new=1", keywords: ["shout out", "shoutout", "thank", "kudos", "recognize"] },
  { id: "work-order", label: "New work order", hint: "Maintenance request", icon: Wrench, page: "/work-orders", to: "/work-orders?new=1", keywords: ["work order", "repair", "broken", "fix", "maintenance"] },
  { id: "task", label: "New task", hint: "Tasks", icon: ListPlus, page: "/tasks", to: "/tasks?new=1", keywords: ["task", "todo", "to do", "reminder"] },
  { id: "visitor", label: "Sign in a visitor", hint: "Visitor log", icon: BookUser, page: "/visitors", to: "/visitors?new=1", keywords: ["visitor", "guest", "sign in", "check in"] },
  { id: "package", label: "Log a package", hint: "Packages & mail", icon: PackageOpen, page: "/packages", to: "/packages?new=1", keywords: ["package", "mail", "delivery", "parcel"] },
  { id: "lead", label: "Add a lead", hint: "Sales pipeline", icon: UserPlus, page: "/pipeline", to: "/pipeline?new=1", keywords: ["lead", "inquiry", "prospect", "tour"] },
  { id: "announcement", label: "Post an announcement", hint: "Announcements", icon: Megaphone, page: "/announcements", to: "/announcements?new=1", keywords: ["announcement", "announce", "post", "notice"] },
  { id: "clock", label: "Clock in or out", hint: "Time clock", icon: Clock, page: "/time-clock", to: "/time-clock", keywords: ["clock", "punch", "time", "shift"] },
  { id: "med-pass", label: "Start med pass", hint: "Medications", icon: Pill, page: "/medications", to: "/medications", keywords: ["med", "meds", "medication", "emar", "mar", "pass"] },
  { id: "call-lights", label: "Answer call lights", hint: "Call lights", icon: BellRing, page: "/call-lights", to: "/call-lights", keywords: ["call light", "call", "pendant", "help"] },
];
