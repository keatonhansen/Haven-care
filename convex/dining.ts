import { stableToken } from "./authIdentity";
import { opsMutation as mutation, opsQuery as query } from "./residentServer";
import { v } from "convex/values";
import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import { suggestCharge, withdrawSuggestions } from "./chargeSuggestions.ts";
import { communityDay, parseGuestMeals } from "./chargeLogic.ts";
import { isFeatureOn, requireFeature } from "./featureGuard.ts";
import { defaultLocation } from "./locationScope.ts";
import type { Doc, Id } from "./_generated/dataModel.d.ts";

const FEATURE = "dining";

/** Dining records don't carry a community, so tie them to the resident's, or else the user's own. */
async function diningLocation(ctx: QueryCtx | MutationCtx, user: Doc<"users">, leadId?: Id<"leads">): Promise<Id<"locations"> | undefined> {
  if (leadId) return (await ctx.db.get("leads", leadId))?.locationId;
  return defaultLocation(user);
}

async function getUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return ctx.db
    .query("users")
    .withIndex("by_token", (q) =>
      q.eq("tokenIdentifier", stableToken(identity)),
    )
    .unique();
}

// ─── Default menu data ────────────────────────────────────────────────────────

export const DEFAULT_MENUS: Record<number, Record<string, { name: string; type: "entree" | "side" | "dessert" }[]>> = {
  0: {
    Breakfast: [{ name: "Scrambled eggs & bacon", type: "entree" }, { name: "Fresh fruit", type: "side" }, { name: "100% juice", type: "side" }, { name: "Whole grain toast", type: "side" }],
    Lunch: [{ name: "Garden tomato soup", type: "entree" }, { name: "Egg salad sandwich", type: "entree" }, { name: "Garden salad", type: "side" }, { name: "Vanilla pudding", type: "dessert" }],
    Dinner: [{ name: "Chicken Cordon Bleu with cream sauce", type: "entree" }, { name: "Roasted pork", type: "entree" }, { name: "Herb mashed potatoes", type: "side" }, { name: "Fresh green beans", type: "side" }, { name: "Dinner roll", type: "side" }, { name: "Cheesecake with fruit topping", type: "dessert" }],
  },
  1: {
    Breakfast: [{ name: "Skillet eggs with hash browns", type: "entree" }, { name: "100% juice", type: "side" }, { name: "Whole grain toast", type: "side" }],
    Lunch: [{ name: "Honey Dijon roasted chicken", type: "entree" }, { name: "Fettuccine Alfredo", type: "entree" }, { name: "Salad bar", type: "side" }, { name: "Oatmeal raisin cookie", type: "dessert" }],
    Dinner: [{ name: "Honey Dijon roasted chicken", type: "entree" }, { name: "Marinated rib eye steak", type: "entree" }, { name: "Mashed potatoes", type: "side" }, { name: "Green asparagus", type: "side" }, { name: "Cinnamon coffee cake", type: "dessert" }],
  },
  2: {
    Breakfast: [{ name: "Chef's choice omelet", type: "entree" }, { name: "Fresh fruit", type: "side" }, { name: "100% juice", type: "side" }],
    Lunch: [{ name: "BBQ chicken thigh", type: "entree" }, { name: "Hawaiian burger", type: "entree" }, { name: "Veggie pasta salad", type: "side" }, { name: "Peach cobbler", type: "dessert" }],
    Dinner: [{ name: "Almond crusted chicken", type: "entree" }, { name: "Grilled salmon", type: "entree" }, { name: "Rice orzo pilaf", type: "side" }, { name: "Lemon roasted broccoli", type: "side" }, { name: "Cheesecake slice", type: "dessert" }],
  },
  3: {
    Breakfast: [{ name: "French breakfast casserole", type: "entree" }, { name: "Fresh fruit", type: "side" }, { name: "100% juice", type: "side" }],
    Lunch: [{ name: "Oven fried cod", type: "entree" }, { name: "Sweet and sour pork", type: "entree" }, { name: "Garlic mashed potatoes", type: "side" }, { name: "Strawberry cheesecake", type: "dessert" }],
    Dinner: [{ name: "Bacon wrapped pork tenderloin", type: "entree" }, { name: "Classic sirloin steak with gravy", type: "entree" }, { name: "Mashed potatoes", type: "side" }, { name: "May corn", type: "side" }, { name: "Bread pudding", type: "dessert" }],
  },
  4: {
    Breakfast: [{ name: "Sausage biscuit", type: "entree" }, { name: "Egg of choice", type: "entree" }, { name: "Fresh fruit", type: "side" }],
    Lunch: [{ name: "Skillet beef patty with gravy", type: "entree" }, { name: "Monterey chicken with mushrooms", type: "entree" }, { name: "Parsley noodles", type: "side" }, { name: "Key lime torte", type: "dessert" }],
    Dinner: [{ name: "Skillet beef patty with gravy", type: "entree" }, { name: "Scalloped ham and potatoes", type: "entree" }, { name: "Parsley noodles", type: "side" }, { name: "Sautéed carrots", type: "side" }, { name: "Key lime torte", type: "dessert" }],
  },
  5: {
    Breakfast: [{ name: "Ham, egg & cheese casserole", type: "entree" }, { name: "Fresh fruit", type: "side" }],
    Lunch: [{ name: "Monterey chicken with mushrooms", type: "entree" }, { name: "Taco salad", type: "side" }, { name: "Fudge bar", type: "dessert" }],
    Dinner: [{ name: "Baby back pork ribs", type: "entree" }, { name: "Chicken alfredo bake", type: "entree" }, { name: "Southern baked beans", type: "side" }, { name: "Corn on the cob", type: "side" }, { name: "Fruit crisp", type: "dessert" }],
  },
  6: {
    Breakfast: [{ name: "Scrambled eggs & bacon", type: "entree" }, { name: "Fresh fruit", type: "side" }, { name: "Whole grain toast", type: "side" }],
    Lunch: [{ name: "Apricot glazed pork roast", type: "entree" }, { name: "Chicken enchiladas", type: "entree" }, { name: "Seasoned brown rice", type: "side" }, { name: "Chocolate peanut butter pie", type: "dessert" }],
    Dinner: [{ name: "Apricot glazed pork roast", type: "entree" }, { name: "Chicken enchiladas", type: "entree" }, { name: "Seasoned brown rice", type: "side" }, { name: "Capri blend vegetables", type: "side" }, { name: "Chocolate peanut butter pie", type: "dessert" }],
  },
};

const DEFAULT_ANYTIME: Record<"breakfast" | "lunchEntrees" | "sides", string[]> = {
  breakfast: [
    "Hot oatmeal (until 9:30am)",
    "Buttery toast (jam or avocado available)",
    "Eggs cooked to order — 2 any style",
    "Cold cereal (ask for today's options)",
    "Pancakes — 2 with butter & syrup",
    "Fresh fruit cup",
    "Bacon or sausage (side)",
  ],
  lunchEntrees: [
    "Turkey & Swiss sandwich (grilled or cold, fries or chips)",
    "BLT wrap (flour, spinach, or wheat tortilla)",
    "Chef salad (turkey, cheese, boiled egg, veggies)",
    "The Abbington Burger (all beef, Dijon-aioli, sesame bun)",
    "Chicken tenders — 2 crispy with sauce & fries",
    "2 Street tacos (chicken, shrimp, or beef)",
    "Grilled cheese sandwich (fries or fruit)",
    "Spaghetti & meatballs (marinara, parmesan, garlic bread)",
  ],
  sides: [
    "Fries",
    "Chips",
    "Applesauce",
    "Side salad",
    "Fresh fruit cup",
    "Mashed potatoes",
    "Green beans",
    "Dinner roll",
    "Steamed vegetables",
  ],
};

// ─── Menu queries ─────────────────────────────────────────────────────────────
// The 3-week cycle menu (planned meals, dietitian approval, substitutions) lives in menuCycle.ts.

export const getAnytimeMenus = query({
  args: {},
  handler: async (ctx): Promise<Record<"breakfast" | "lunchEntrees" | "sides", string[]>> => {
    const user = await getUser(ctx);
    if (!user) return DEFAULT_ANYTIME;
    if (!(await isFeatureOn(ctx, await diningLocation(ctx, user), FEATURE))) return DEFAULT_ANYTIME;
    const stored = await ctx.db.query("dining_anytime").collect();
    const result = { ...DEFAULT_ANYTIME };
    for (const row of stored) {
      result[row.category] = row.items;
    }
    return result;
  },
});

// ─── Menu mutations ───────────────────────────────────────────────────────────

export const updateAnytimeCategory = mutation({
  args: {
    category: v.union(v.literal("breakfast"), v.literal("lunchEntrees"), v.literal("sides")),
    items: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    await requireFeature(ctx, await diningLocation(ctx, user), FEATURE);
    const existing = await ctx.db
      .query("dining_anytime")
      .withIndex("by_category", (q) => q.eq("category", args.category))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, { items: args.items, updatedBy: user._id });
    } else {
      await ctx.db.insert("dining_anytime", {
        category: args.category,
        items: args.items,
        updatedBy: user._id,
      });
    }
  },
});

// ─── Orders ───────────────────────────────────────────────────────────────────

export const createOrder = mutation({
  args: {
    leadId: v.id("leads"),
    residentName: v.string(),
    room: v.optional(v.string()),
    meal: v.union(v.literal("Breakfast"), v.literal("Lunch"), v.literal("Dinner"), v.literal("Snack")),
    allergies: v.optional(v.string()),
    dietPrefs: v.optional(v.string()),
    texture: v.optional(v.string()),
    fluidConsistency: v.optional(v.string()),
    entree: v.string(),
    sides: v.array(v.string()),
    beverage: v.optional(v.string()),
    soup: v.optional(v.string()),
    dessert: v.optional(v.string()),
    notes: v.optional(v.string()),
    cnaName: v.optional(v.string()),
    price: v.number(),
    guestMeals: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    await requireFeature(ctx, await diningLocation(ctx, user, args.leadId), FEATURE);
    if (args.guestMeals !== undefined && parseGuestMeals(String(args.guestMeals)) === undefined) {
      throw new ConvexError({ message: "Guests must be a whole number from 0 to 20", code: "BAD_REQUEST" });
    }
    const now = new Date();
    const billingMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    return ctx.db.insert("dining_orders", {
      ...args,
      status: "pending",
      billingMonth,
      createdBy: user._id,
    });
  },
});

export const updateOrderStatus = mutation({
  args: {
    id: v.id("dining_orders"),
    status: v.union(v.literal("pending"), v.literal("ready"), v.literal("delivered")),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const order = await ctx.db.get(args.id);
    if (!order) throw new ConvexError({ message: "Order not found", code: "NOT_FOUND" });
    await requireFeature(ctx, await diningLocation(ctx, user, order.leadId), FEATURE);
    await ctx.db.patch(args.id, { status: args.status });
    if (args.status === "delivered" && order.status !== "delivered") {
      // Delivered trays (and any guests' meals) go to billing to confirm
      const serviceDate = communityDay(new Date().toISOString());
      const detail = `${order.meal}: ${order.entree}`;
      await suggestCharge(ctx, user, {
        leadId: order.leadId, source: "meal_tray", sourceId: order._id, itemName: "Meal tray delivery",
        fallbackCategory: "dining", quantity: 1, unitPriceCents: Math.round(order.price * 100), serviceDate, detail,
      });
      if ((order.guestMeals ?? 0) > 0) {
        await suggestCharge(ctx, user, {
          leadId: order.leadId, source: "guest_meal", sourceId: order._id, itemName: "Guest meal",
          fallbackCategory: "dining", quantity: order.guestMeals ?? 0, serviceDate, detail,
        });
      }
    }
  },
});

export const deleteOrder = mutation({
  args: { id: v.id("dining_orders") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const order = await ctx.db.get("dining_orders", args.id);
    await requireFeature(ctx, await diningLocation(ctx, user, order?.leadId), FEATURE);
    await ctx.db.delete(args.id);
    await withdrawSuggestions(ctx, "meal_tray", args.id);
    await withdrawSuggestions(ctx, "guest_meal", args.id);
  },
});

export const listOrders = query({
  args: {
    status: v.optional(v.union(v.literal("pending"), v.literal("ready"), v.literal("delivered"), v.literal("all"))),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return [];
    if (!(await isFeatureOn(ctx, await diningLocation(ctx, user), FEATURE))) return [];
    const all = await ctx.db.query("dining_orders").order("desc").take(200);
    if (!args.status || args.status === "all") return all;
    return all.filter((o) => o.status === args.status);
  },
});

export const getPendingCount = query({
  args: {},
  handler: async (ctx): Promise<number> => {
    const user = await getUser(ctx);
    if (!user) return 0;
    if (!(await isFeatureOn(ctx, await diningLocation(ctx, user), FEATURE))) return 0;
    const pending = await ctx.db
      .query("dining_orders")
      .withIndex("by_status", (q) => q.eq("status", "pending"))
      .take(200);
    return pending.length;
  },
});

// Orders for a specific resident (for lead detail Dining tab)
export const getOrdersForResident = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return [];
    if (!(await isFeatureOn(ctx, await diningLocation(ctx, user, args.leadId), FEATURE))) return [];
    return await ctx.db
      .query("dining_orders")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .order("desc")
      .take(50);
  },
});

// ─── Billing ──────────────────────────────────────────────────────────────────

export const getBillingForMonth = query({
  args: { billingMonth: v.string() },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return { orders: [], totals: { trays: 0, revenue: 0 } };
    if (!(await isFeatureOn(ctx, await diningLocation(ctx, user), FEATURE))) return { orders: [], totals: { trays: 0, revenue: 0 } };
    const orders = await ctx.db
      .query("dining_orders")
      .withIndex("by_billing_month", (q) => q.eq("billingMonth", args.billingMonth))
      .collect();
    const trays = orders.length;
    const revenue = orders.reduce((s, o) => s + o.price, 0);
    return { orders, totals: { trays, revenue } };
  },
});
