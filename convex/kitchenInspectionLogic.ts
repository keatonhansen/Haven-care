import { v } from "convex/values";

// Kitchen inspections and service: each type has a cadence, so the page can show what's due.

export const KITCHEN_TYPES = [
  { key: "health_department", label: "Health department inspection", days: 365, hint: "Score and any violations; post the report" },
  { key: "hood_cleaning", label: "Hood & exhaust cleaning", days: 180, hint: "Vendor certificate sticker on the hood" },
  { key: "fire_suppression", label: "Hood fire suppression (Ansul)", days: 180, hint: "Semiannual inspection tag" },
  { key: "dietitian", label: "Dietitian visit", days: 90, hint: "Menu review, kitchen walk, resident diet review" },
  { key: "grease_trap", label: "Grease trap pumping", days: 90, hint: "Hauler manifest" },
  { key: "self_inspection", label: "Monthly kitchen self-inspection", days: 30, hint: "Dining manager's own sanitation check" },
] as const;

export type KitchenType = (typeof KITCHEN_TYPES)[number]["key"];
export const kitchenTypeValidator = v.union(...KITCHEN_TYPES.map((t) => v.literal(t.key)));
export const typeDef = (key: KitchenType) => KITCHEN_TYPES.find((t) => t.key === key)!;

export const resultValidator = v.union(v.literal("pass"), v.literal("pass_with_findings"), v.literal("fail"));
export type KitchenResult = "pass" | "pass_with_findings" | "fail";
export const RESULT_LABELS: Record<KitchenResult, string> = { pass: "Passed", pass_with_findings: "Passed with findings", fail: "Failed" };

export const MAX_FINDINGS = 30;
export const DUE_SOON_DAYS = 30;

const DAY_MS = 86_400_000;
export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

export type DueState = "never" | "ok" | "due_soon" | "overdue";

export function dueState(nextDue: string | null, today: string): DueState {
  if (!nextDue) return "never";
  if (nextDue < today) return "overdue";
  return nextDue <= addDays(today, DUE_SOON_DAYS) ? "due_soon" : "ok";
}

/** When the next one is due: the date on the report if given, else the type's cadence. */
export const nextDueFor = (type: KitchenType, date: string, override?: string) => override || addDays(date, typeDef(type).days);

export type FindingInput = { text: string; critical: boolean };

export function checkInspection(a: { date: string; result: KitchenResult; findings: FindingInput[]; nextDue?: string; score?: number }): string | null {
  if (a.findings.length > MAX_FINDINGS) return `Up to ${MAX_FINDINGS} findings per inspection`;
  if (a.findings.some((f) => !f.text.trim())) return "Each finding needs a description";
  if (a.result !== "pass" && a.findings.length === 0) return "List what the inspector found";
  if (a.nextDue && a.nextDue <= a.date) return "Next due date must be after the inspection";
  if (a.score !== undefined && (!Number.isFinite(a.score) || a.score < 0 || a.score > 1000)) return "Enter a valid score";
  return null;
}
