import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { DEFAULT_MENUS } from "./dining.ts";
import {
  CYCLE_DAYS, DEFAULT_CYCLE_START, SUBSTITUTION_RETENTION_DAYS, approvalStale, cycleDay, isSunday,
} from "./diningLogic.ts";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";
import { can } from "./permissionGuard.ts";
import { logAction } from "./auditLog.ts";
import { addDays } from "./timeClockLogic.ts";

type MenuItem = { name: string; type: "entree" | "side" | "dessert" };
const MEALS = ["Breakfast", "Lunch", "Dinner"] as const;
type MenuMeal = (typeof MEALS)[number];
const mealV = v.union(v.literal("Breakfast"), v.literal("Lunch"), v.literal("Dinner"));
const itemsV = v.array(v.object({ name: v.string(), type: v.union(v.literal("entree"), v.literal("side"), v.literal("dessert")) }));
const MAX_TEXT = 500;

const fail = (code: string, message: string): never => { throw new ConvexError({ code, message }); };
const clip = (s: string | undefined) => (s?.trim() ? s.trim().slice(0, MAX_TEXT) : undefined);
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

async function requireUser(ctx: QueryCtx | MutationCtx): Promise<Doc<"users">> {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Please sign in");
  return user;
}

async function latestApproval(ctx: QueryCtx | MutationCtx) {
  return ctx.db.query("menu_approvals").withIndex("by_approved_at").order("desc").first();
}

/** Stored meals override the defaults; weeks 2 and 3 fall back to week 1's defaults until edited. */
function buildCycle(stored: Doc<"dining_menus">[]) {
  return Array.from({ length: CYCLE_DAYS }, (_, day) => {
    const meals = {} as Record<MenuMeal, MenuItem[]>;
    let custom = false;
    for (const meal of MEALS) {
      const entry = stored.find((s) => s.dayOfWeek === day && s.meal === meal);
      if (entry) custom = true;
      meals[meal] = entry ? entry.items : (DEFAULT_MENUS[day % 7]?.[meal] ?? []);
    }
    return { day, custom, meals };
  });
}

export const getCycle = query({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    // Only 63 possible rows (21 days × 3 meals)
    const stored = await ctx.db.query("dining_menus").take(100);
    const approval = await latestApproval(ctx);
    const cycleStart = approval?.cycleStart ?? DEFAULT_CYCLE_START;
    const lastEditAt = stored.reduce<string | null>((max, s) => (s.updatedAt && (!max || s.updatedAt > max) ? s.updatedAt : max), null);
    return {
      cycleStart,
      todayIndex: cycleDay(args.today, cycleStart),
      days: buildCycle(stored),
      approval,
      lastEditAt,
      stale: approvalStale(approval?.approvedAt ?? null, lastEditAt),
      canApprove: await can(ctx, user, "dietitian", "edit"),
    };
  },
});

/** Today's planned meals for the order form. */
export const today = query({
  args: { today: v.string() },
  handler: async (ctx, args): Promise<Record<MenuMeal, MenuItem[]> | null> => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const approval = await latestApproval(ctx);
    const day = cycleDay(args.today, approval?.cycleStart ?? DEFAULT_CYCLE_START);
    const result = {} as Record<MenuMeal, MenuItem[]>;
    for (const meal of MEALS) {
      const entry = await ctx.db.query("dining_menus").withIndex("by_day_meal", (q) => q.eq("dayOfWeek", day).eq("meal", meal)).unique();
      result[meal] = entry ? entry.items : (DEFAULT_MENUS[day % 7]?.[meal] ?? []);
    }
    return result;
  },
});

export const saveDay = mutation({
  args: { day: v.number(), meal: mealV, items: itemsV },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!Number.isInteger(args.day) || args.day < 0 || args.day >= CYCLE_DAYS) fail("BAD_REQUEST", "Pick a day in the 3-week cycle");
    const items = args.items.map((i) => ({ ...i, name: i.name.trim().slice(0, 120) })).filter((i) => i.name);
    const existing = await ctx.db.query("dining_menus").withIndex("by_day_meal", (q) => q.eq("dayOfWeek", args.day).eq("meal", args.meal)).unique();
    const fields = { items, updatedBy: user._id, updatedAt: new Date().toISOString() };
    if (existing) await ctx.db.patch(existing._id, fields);
    else await ctx.db.insert("dining_menus", { dayOfWeek: args.day, meal: args.meal, ...fields });
  },
});

export const recordApproval = mutation({
  args: {
    cycleStart: v.string(),
    dietitianName: v.string(),
    credential: v.optional(v.string()),
    approvedOn: v.string(),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!(await can(ctx, user, "dietitian", "edit"))) fail("FORBIDDEN", "Only dining, nursing or leadership can record a dietitian approval");
    if (!isSunday(args.cycleStart)) fail("BAD_REQUEST", "The cycle has to start on a Sunday");
    if (!isDate(args.approvedOn)) fail("BAD_REQUEST", "Enter the date the dietitian signed");
    if (args.approvedOn > new Date().toISOString().slice(0, 10)) fail("BAD_REQUEST", "The approval date can't be in the future");
    const dietitianName = args.dietitianName.trim().slice(0, 120);
    if (!dietitianName) fail("BAD_REQUEST", "Enter the dietitian's name");
    const id = await ctx.db.insert("menu_approvals", {
      cycleStart: args.cycleStart,
      dietitianName,
      credential: clip(args.credential),
      approvedOn: args.approvedOn,
      approvedAt: new Date().toISOString(),
      notes: clip(args.notes),
      recordedBy: user._id,
      recordedByName: user.name ?? "Staff",
    });
    await logAction(ctx, {
      action: "create", resourceType: "menu_approval", resourceId: id, resourceLabel: dietitianName,
      description: `Recorded dietitian approval of the 3-week cycle menu by ${dietitianName}`,
    });
    return id;
  },
});

// ─── Substitutions ────────────────────────────────────────────────────────────

export const listSubstitutions = query({
  args: { locationId: v.optional(v.id("locations")), today: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return { locationId: null, rows: [] };
    const since = addDays(args.today, -SUBSTITUTION_RETENTION_DAYS);
    const rows = await ctx.db
      .query("meal_substitutions")
      .withIndex("by_location_and_date", (q) => q.eq("locationId", locationId).gte("date", since))
      .order("desc")
      .take(300);
    return { locationId, rows };
  },
});

export const addSubstitution = mutation({
  args: {
    locationId: v.optional(v.id("locations")),
    date: v.string(),
    meal: mealV,
    planned: v.string(),
    served: v.string(),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const locationId: Id<"locations"> | null = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return fail("FORBIDDEN", "Pick a community you have access to");
    if (!isDate(args.date)) fail("BAD_REQUEST", "Enter the date the meal was served");
    if (args.date > addDays(new Date().toISOString().slice(0, 10), 1)) fail("BAD_REQUEST", "Log substitutions after they're served");
    const planned = args.planned.trim().slice(0, 200);
    const served = args.served.trim().slice(0, 200);
    if (!planned || !served) fail("BAD_REQUEST", "Enter what was planned and what was served instead");
    return ctx.db.insert("meal_substitutions", {
      locationId, date: args.date, meal: args.meal, planned, served, reason: clip(args.reason),
      recordedBy: user._id, recordedByName: user.name ?? "Staff",
    });
  },
});
