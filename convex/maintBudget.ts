import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import {
  canEditMaintenance, fail, latestLoggableDay, requireLocation, requireMaintenanceEditor, requireUser,
} from "./maintenanceAccess.ts";
import {
  CATEGORY_LABEL, MAX_MONTH_EXPENSES, isBudgetCategory, isMonth, monthRange, spendByCategory, validateBudgets, validateExpense,
} from "./maintBudgetLogic.ts";

import { isFeatureOn, requireFeature } from "./featureGuard.ts";

const FEATURE = "maintenance_budget";
const NO_ACCESS = "Only maintenance staff and administrators can set the budget";

function requireMonth(month: string) {
  if (!isMonth(month)) fail("BAD_REQUEST", "Pick a month");
}

function monthExpenses(ctx: QueryCtx, locationId: Id<"locations">, month: string) {
  const { start, end } = monthRange(month);
  return ctx.db
    .query("maint_expenses")
    .withIndex("by_location_and_date", (q) => q.eq("locationId", locationId).gte("date", start).lte("date", end))
    .order("desc")
    .take(MAX_MONTH_EXPENSES);
}

/** The monthly budget, what's been spent in the month by category, and that month's expense log. */
export const overview = query({
  args: { locationId: v.optional(v.id("locations")), month: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    requireMonth(args.month);
    const locationId = await resolveLocation(ctx, user, args.locationId);
    const empty: Record<string, number> = {};
    if (!locationId) return { locationId: null, monthly: empty, spent: empty, totalSpent: 0, expenses: [], canEdit: false, updatedByName: null };
    if (!(await isFeatureOn(ctx, locationId, FEATURE))) return { locationId: null, monthly: empty, spent: empty, totalSpent: 0, expenses: [], canEdit: false, updatedByName: null };
    const budget = await ctx.db.query("maint_budgets").withIndex("by_location", (q) => q.eq("locationId", locationId)).unique();
    const expenses = await monthExpenses(ctx, locationId, args.month);
    const { byCategory, total } = spendByCategory(expenses);
    const editor = canEditMaintenance(user);
    return {
      locationId,
      monthly: budget?.monthly ?? {},
      updatedByName: budget?.updatedByName ?? null,
      spent: byCategory,
      totalSpent: total,
      expenses: expenses.map((e) => ({ ...e, canDelete: editor || e.loggedById === user._id })),
      canEdit: editor,
    };
  },
});

export const saveBudgets = mutation({
  args: { locationId: v.optional(v.id("locations")), monthly: v.record(v.string(), v.number()) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    requireMaintenanceEditor(user, NO_ACCESS);
    const locationId = await requireLocation(ctx, user, args.locationId);
    await requireFeature(ctx, locationId, FEATURE);
    const err = validateBudgets(args.monthly);
    if (err) fail("BAD_REQUEST", err);
    // Drop zero rows so an unbudgeted category stays unset.
    const monthly = Object.fromEntries(Object.entries(args.monthly).filter(([, c]) => c > 0));
    const fields = { monthly, updatedByName: user.name ?? "Staff", updatedAt: new Date().toISOString() };
    const existing = await ctx.db.query("maint_budgets").withIndex("by_location", (q) => q.eq("locationId", locationId)).unique();
    if (existing) await ctx.db.patch("maint_budgets", existing._id, fields);
    else await ctx.db.insert("maint_budgets", { locationId, ...fields });
    await logAction(ctx, {
      action: existing ? "update" : "create", resourceType: "maint_budget", resourceId: locationId,
      before: existing?.monthly, after: monthly, description: "Updated the monthly maintenance budget",
    });
    return null;
  },
});

export const logExpense = mutation({
  args: {
    locationId: v.optional(v.id("locations")),
    date: v.string(),
    category: v.string(),
    vendorName: v.optional(v.string()),
    description: v.string(),
    amountCents: v.number(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const locationId = await requireLocation(ctx, user, args.locationId);
    await requireFeature(ctx, locationId, FEATURE);
    const input = { ...args, vendorName: args.vendorName?.trim() ?? "", description: args.description.trim() };
    const err = validateExpense(input, latestLoggableDay());
    if (err) fail("BAD_REQUEST", err);
    const inMonth = await monthExpenses(ctx, locationId, args.date.slice(0, 7));
    if (inMonth.length >= MAX_MONTH_EXPENSES) fail("BAD_REQUEST", `A month can hold up to ${MAX_MONTH_EXPENSES} expenses`);
    return await ctx.db.insert("maint_expenses", {
      locationId, date: input.date, category: input.category, vendorName: input.vendorName,
      description: input.description, amountCents: input.amountCents,
      loggedById: user._id, loggedByName: user.name ?? "Staff",
    });
  },
});

export const deleteExpense = mutation({
  args: { id: v.id("maint_expenses") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const expense = await ctx.db.get("maint_expenses", args.id);
    if (!expense) return fail("NOT_FOUND", "Expense not found");
    await requireLocation(ctx, user, expense.locationId);
    await requireFeature(ctx, expense.locationId, FEATURE);
    if (expense.loggedById !== user._id && !canEditMaintenance(user)) fail("FORBIDDEN", "Only the person who logged it or an administrator can remove it");
    await ctx.db.delete("maint_expenses", args.id);
    await logAction(ctx, {
      action: "delete", resourceType: "maint_expense", resourceId: args.id, resourceLabel: expense.description,
      before: {
        date: expense.date, category: isBudgetCategory(expense.category) ? CATEGORY_LABEL[expense.category] : expense.category,
        amountCents: expense.amountCents, vendorName: expense.vendorName,
      },
      description: `Removed maintenance expense from ${expense.date}`,
    });
    return null;
  },
});
