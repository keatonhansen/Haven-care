import { v } from "convex/values";
import type { RoleKey } from "./permissionsLogic";

// Employee handbook and policy & procedure manual. Staff acknowledge each version they're
// asked to; publishing a new version asks everyone again.

export const POLICY_KINDS = [
  { key: "handbook", label: "Employee handbook" },
  { key: "policy", label: "Policy" },
  { key: "procedure", label: "Procedure" },
] as const;
export type PolicyKind = (typeof POLICY_KINDS)[number]["key"];
export const kindValidator = v.union(...POLICY_KINDS.map((k) => v.literal(k.key)));

export const POLICY_CATEGORIES = [
  "Administration", "Resident rights", "Clinical care", "Medications", "Infection control", "Emergency preparedness",
  "Dining", "Maintenance & safety", "Human resources", "Privacy (HIPAA)", "Activities", "Other",
] as const;

export const BODY_MAX = 60_000;

/** Whether a policy applies to a staff member's role. No audience means everyone. */
export const appliesTo = (audience: readonly RoleKey[] | undefined, role: RoleKey | undefined) =>
  !audience || audience.length === 0 || (!!role && audience.includes(role));

export function checkPolicy(p: { title: string; body: string; effectiveDate: string; hasFile: boolean }): string | null {
  if (!p.title.trim()) return "Enter a title";
  if (!p.body.trim() && !p.hasFile) return "Write the policy or attach the document";
  if (p.body.length > BODY_MAX) return "The policy text is too long. Attach it as a file instead";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.effectiveDate)) return "Enter the effective date";
  return null;
}
