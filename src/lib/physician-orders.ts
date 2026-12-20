import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { ConvexError } from "convex/values";

export function errorMessage(err: unknown, fallback: string) {
  return err instanceof ConvexError ? (err.data as { message: string }).message : fallback;
}

export type OrderStatus = Doc<"physician_orders">["status"];

// Mirrors REFILL_THRESHOLD in convex/refills.ts
export const REFILL_THRESHOLD = 10;

export const ROUTE_LABELS: Record<Doc<"physician_orders">["route"], string> = {
  oral: "Oral",
  topical: "Topical",
  injection: "Injection",
  inhaled: "Inhaled",
  other: "Other",
};

export const STATUS_META: Record<OrderStatus, { label: string; className: string }> = {
  received: { label: "Needs Matching", className: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  processing: { label: "Ready to Fill", className: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300" },
  filled: { label: "Filled · Awaiting Delivery", className: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300" },
  delivered: { label: "Delivered · On eMAR", className: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300" },
  rejected: { label: "Rejected", className: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" },
};

export const TIME_WINDOW_OPTIONS = [
  { value: "morning", label: "Morning (8 AM)" },
  { value: "noon", label: "Noon (12 PM)" },
  { value: "evening", label: "Evening (5 PM)" },
  { value: "bedtime", label: "Bedtime (9 PM)" },
] as const;

/** Pre-fill the dose count from a quantity like "30 tablets" */
export function parseDoseCount(quantity?: string): string {
  const match = quantity?.match(/\d+/);
  return match ? match[0] : "";
}

/** Rough guess of eMAR time slots from a free-text frequency like "twice daily" */
export function suggestTimeWindows(frequency: string): string[] {
  const f = frequency.toLowerCase();
  if (/(four times|qid|4x)/.test(f)) return ["morning", "noon", "evening", "bedtime"];
  if (/(three times|tid|3x)/.test(f)) return ["morning", "noon", "evening"];
  if (/(twice|bid|2x)/.test(f)) return ["morning", "evening"];
  if (/(bedtime|hs|night)/.test(f)) return ["bedtime"];
  if (/(evening|pm)/.test(f)) return ["evening"];
  if (/noon|lunch/.test(f)) return ["noon"];
  return ["morning"];
}
