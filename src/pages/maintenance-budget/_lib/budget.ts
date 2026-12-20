import type { BudgetLevel } from "@/convex/maintBudgetLogic.ts";
import { formatCents } from "@/convex/chargeLogic.ts";
import { format } from "date-fns";
import { localToday } from "@/lib/day.ts";

export { displayDate, localToday } from "@/lib/day.ts";
export { formatCents };

export const thisMonth = () => localToday().slice(0, 7);
export const monthLabel = (month: string) => format(new Date(`${month}-01T12:00:00`), "MMMM yyyy");

export const BAR_STYLE: Record<BudgetLevel, string> = {
  none: "bg-muted-foreground/30",
  ok: "bg-emerald-500",
  warn: "bg-amber-500",
  over: "bg-red-500",
};

export const TEXT_STYLE: Record<BudgetLevel, string> = {
  none: "text-muted-foreground",
  ok: "text-muted-foreground",
  warn: "text-amber-700 dark:text-amber-400",
  over: "text-red-700 dark:text-red-400 font-medium",
};

/** "1234.5" style input to cents for budget fields; blank counts as 0, null when invalid. */
export function budgetCents(text: string): number | null {
  if (!text.trim()) return 0;
  const m = /^\s*\$?(\d{1,7}(?:,\d{3})*)(?:\.(\d{1,2}))?\s*$/.exec(text);
  if (!m) return null;
  return Number(m[1].replace(/,/g, "")) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
}

export const centsInput = (cents: number | undefined) => (cents ? (cents / 100).toFixed(2).replace(/\.00$/, "") : "");
