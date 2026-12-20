import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { budgetLevel, monthRange, shiftMonth, spendByCategory, validateBudgets, validateExpense } from "./maintBudgetLogic";

describe("maintenance budget rules", () => {
  it("turns amber at 85% and red only once over", () => {
    expect(budgetLevel(0, 0)).toBe("none");
    expect(budgetLevel(100, 0)).toBe("over");
    expect(budgetLevel(8499, 10000)).toBe("ok");
    expect(budgetLevel(8500, 10000)).toBe("warn");
    expect(budgetLevel(10000, 10000)).toBe("warn");
    expect(budgetLevel(10001, 10000)).toBe("over");
  });

  it("handles month ranges and shifting across years", () => {
    expect(monthRange("2028-02")).toEqual({ start: "2028-02-01", end: "2028-02-29" });
    expect(monthRange("2026-11")).toEqual({ start: "2026-11-01", end: "2026-11-30" });
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
  });

  it("sums spending in cents", () => {
    expect(spendByCategory([{ category: "hvac", amountCents: 10 }, { category: "hvac", amountCents: 20 }, { category: "pest", amountCents: 5 }]))
      .toEqual({ byCategory: { hvac: 30, pest: 5 }, total: 35 });
  });

  it("validates budgets and expenses", () => {
    expect(validateBudgets({ hvac: 50000 })).toBeNull();
    expect(validateBudgets({ moon: 1 })).toMatch(/category/);
    expect(validateBudgets({ hvac: 1.5 })).toMatch(/budget/);
    expect(validateBudgets({ hvac: -1 })).toMatch(/budget/);
    const ok = { date: "2026-06-01", category: "hvac", vendorName: "", description: "Filters", amountCents: 1299 };
    expect(validateExpense(ok, "2026-06-15")).toBeNull();
    expect(validateExpense({ ...ok, date: "2026-06-20" }, "2026-06-15")).toMatch(/future/);
    expect(validateExpense({ ...ok, amountCents: 0 }, "2026-06-15")).toMatch(/amount/);
    expect(validateExpense({ ...ok, amountCents: 12.5 }, "2026-06-15")).toMatch(/amount/);
    expect(validateExpense({ ...ok, description: " " }, "2026-06-15")).toMatch(/for/);
    expect(validateExpense({ ...ok, category: "x" }, "2026-06-15")).toMatch(/category/);
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const otherLocation = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, role: "maintenance" | "cna", loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return identity;
  };
  return {
    locationId,
    tech: await make("tech", "maintenance", locationId),
    aide: await make("aide", "cna", locationId),
    outsider: await make("out", "maintenance", otherLocation),
  };
}

const today = new Date().toISOString().slice(0, 10);
const month = today.slice(0, 7);

describe("maintenance budget", () => {
  it("only lets maintenance set the budget at their own community", async () => {
    const t = convexTest(schema, modules);
    const { locationId, tech, aide, outsider } = await setup(t);
    await expect(aide.mutation(api.maintBudget.saveBudgets, { locationId, monthly: { hvac: 100000 } })).rejects.toThrow(/maintenance staff/);
    await expect(outsider.mutation(api.maintBudget.saveBudgets, { locationId, monthly: { hvac: 100000 } })).rejects.toThrow(/access/);
    await tech.mutation(api.maintBudget.saveBudgets, { locationId, monthly: { hvac: 100000, pest: 0 } });
    const data = await aide.query(api.maintBudget.overview, { locationId, month });
    expect(data?.monthly).toEqual({ hvac: 100000 });
    expect(data?.canEdit).toBe(false);
  });

  it("totals the month's spending and limits who can remove an entry", async () => {
    const t = convexTest(schema, modules);
    const { locationId, tech, aide, outsider } = await setup(t);
    const id = await aide.mutation(api.maintBudget.logExpense, { locationId, date: today, category: "hvac", description: "Filters", amountCents: 4550 });
    await tech.mutation(api.maintBudget.logExpense, { locationId, date: today, category: "hvac", vendorName: "Cool Air", description: "Service call", amountCents: 20000 });
    await tech.mutation(api.maintBudget.logExpense, { locationId, date: "2020-01-15", category: "hvac", description: "Old", amountCents: 999 });
    const data = await tech.query(api.maintBudget.overview, { locationId, month });
    expect(data?.spent).toEqual({ hvac: 24550 });
    expect(data?.totalSpent).toBe(24550);
    expect(data?.expenses).toHaveLength(2);
    await expect(outsider.mutation(api.maintBudget.deleteExpense, { id })).rejects.toThrow(/access/);
    await tech.mutation(api.maintBudget.deleteExpense, { id });
    expect((await tech.query(api.maintBudget.overview, { locationId, month }))?.totalSpent).toBe(20000);
  });
});
