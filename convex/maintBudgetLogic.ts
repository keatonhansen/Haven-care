// Maintenance budget rules: a monthly budget per spending category and a spenddown log.
// Amounts are whole cents.

export const BUDGET_CATEGORIES = [
  { key: "repairs", label: "Repairs and parts" },
  { key: "hvac", label: "HVAC" },
  { key: "plumbing", label: "Plumbing" },
  { key: "electrical", label: "Electrical" },
  { key: "grounds", label: "Grounds and snow" },
  { key: "pest", label: "Pest control" },
  { key: "contracts", label: "Contract services" },
  { key: "supplies", label: "Supplies and tools" },
  { key: "vehicles", label: "Vehicles" },
  { key: "equipment", label: "Equipment and capital" },
  { key: "other", label: "Other" },
] as const;

export type BudgetCategory = (typeof BUDGET_CATEGORIES)[number]["key"];
export const CATEGORY_LABEL = Object.fromEntries(BUDGET_CATEGORIES.map((c) => [c.key, c.label])) as Record<BudgetCategory, string>;
export const isBudgetCategory = (s: string): s is BudgetCategory => s in CATEGORY_LABEL;

/** Share of the budget spent at which the bar turns amber. */
export const WARN_RATIO = 0.85;
export const MAX_AMOUNT_CENTS = 100_000_000; // $1,000,000
export const MAX_TEXT = 160;
export const MAX_MONTH_EXPENSES = 1000;

export type BudgetLevel = "none" | "ok" | "warn" | "over";

/** Amber from 85% of the budget, red once spending passes it. No budget set but money spent counts as over. */
export function budgetLevel(spentCents: number, budgetCents: number): BudgetLevel {
  if (budgetCents <= 0) return spentCents > 0 ? "over" : "none";
  if (spentCents > budgetCents) return "over";
  if (spentCents >= budgetCents * WARN_RATIO) return "warn";
  return "ok";
}

export const isMonth = (s: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

/** First and last calendar day of a YYYY-MM month. */
export function monthRange(month: string): { start: string; end: string } {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start: `${month}-01`, end: `${month}-${String(last).padStart(2, "0")}` };
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function validateBudgets(monthly: Record<string, number>): string | null {
  for (const [key, cents] of Object.entries(monthly)) {
    if (!isBudgetCategory(key)) return "Unknown category";
    if (!Number.isInteger(cents) || cents < 0 || cents > MAX_AMOUNT_CENTS) return "Enter a budget between $0 and $1,000,000";
  }
  return null;
}

export type ExpenseInput = { date: string; category: string; vendorName: string; description: string; amountCents: number };

export function validateExpense(e: ExpenseInput, latestAllowed: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date) || e.date < "2000-01-01") return "Enter the date";
  if (e.date > latestAllowed) return "The date can't be in the future";
  if (!isBudgetCategory(e.category)) return "Pick a category";
  if (!e.description.trim()) return "Say what the money was for";
  if (e.description.length > MAX_TEXT || e.vendorName.length > MAX_TEXT) return "That entry is too long";
  if (!Number.isInteger(e.amountCents) || e.amountCents <= 0) return "Enter an amount above $0";
  if (e.amountCents > MAX_AMOUNT_CENTS) return "That amount is too large";
  return null;
}

type Spend = { category: string; amountCents: number };

/** Spent per category and in total for a month's expenses. */
export function spendByCategory(expenses: Spend[]): { byCategory: Record<string, number>; total: number } {
  const byCategory: Record<string, number> = {};
  let total = 0;
  for (const e of expenses) {
    byCategory[e.category] = (byCategory[e.category] ?? 0) + e.amountCents;
    total += e.amountCents;
  }
  return { byCategory, total };
}
