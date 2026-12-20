import { v } from "convex/values";

// Pure rules for care partners (home health, hospice, physicians, pharmacies, therapy), shared by the server and the pages.

export const PARTNER_TYPES = ["home_health", "hospice", "physician", "pharmacy", "therapy", "other"] as const;
export type PartnerType = (typeof PARTNER_TYPES)[number];
export const partnerTypeValidator = v.union(
  v.literal("home_health"), v.literal("hospice"), v.literal("physician"),
  v.literal("pharmacy"), v.literal("therapy"), v.literal("other"),
);
export const PARTNER_TYPE_LABELS: Record<PartnerType, string> = {
  home_health: "Home health",
  hospice: "Hospice",
  physician: "Physician",
  pharmacy: "Pharmacy",
  therapy: "Therapy",
  other: "Other",
};

export const NAME_MAX = 120;
export const TEXT_MAX = 500;
export const ROLE_MAX = 120;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The problem with a partner's details, or null when they are fine. */
export function partnerProblem(p: { name: string; email?: string; website?: string }): string | null {
  const name = p.name.trim();
  if (!name) return "Partner name is required";
  if (name.length > NAME_MAX) return `Partner name must be ${NAME_MAX} characters or less`;
  if (p.email?.trim() && !EMAIL.test(p.email.trim())) return "Enter a valid email";
  if (p.website?.trim() && !/^https?:\/\//i.test(p.website.trim())) return "Website must start with http:// or https://";
  return null;
}

/** The problem with linking a partner to a resident, or null when it is fine. */
export function assignmentProblem(a: { role?: string; startedOn?: string }, today: string): string | null {
  if (a.role && a.role.trim().length > ROLE_MAX) return `Keep the service note to ${ROLE_MAX} characters or less`;
  if (a.startedOn) {
    if (!DAY.test(a.startedOn)) return "Pick a valid start date";
    if (a.startedOn > today) return "The start date can't be in the future";
  }
  return null;
}

type Assignment = { endedOn?: string };
export const isCurrent = (a: Assignment) => !a.endedOn;

/** How many residents a partner serves now, and how many it served before. */
export function partnerCounts(assignments: Assignment[]) {
  const current = assignments.filter(isCurrent).length;
  return { current, past: assignments.length - current };
}
