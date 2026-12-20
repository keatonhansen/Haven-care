import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import { getCurrentUser, canAccessLocation, isCorporate } from "./locationScope.ts";
import { DEFAULT_RATE_CARD, isValidPriceCents, rateGroupValidator } from "./chargeLogic.ts";
import { can } from "./permissionGuard.ts";
import { logAction } from "./auditLog.ts";
import type { Id } from "./_generated/dataModel.d.ts";

function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

/** The community's monthly rate card. Billing roles only. */
export const list = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "billing", "manage"))) return null;
    const fallback = isCorporate(user) && !args.locationId && !user.locationId ? (await ctx.db.query("locations").first())?._id : undefined;
    const locationId: Id<"locations"> | undefined = args.locationId ?? user.locationId ?? fallback;
    if (!locationId || !canAccessLocation(user, locationId)) return { rows: [], locationId: null };
    const rows = await ctx.db.query("rate_card_items").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(200);
    rows.sort((a, b) => a.sortOrder - b.sortOrder);
    return { rows, locationId };
  },
});

async function requireManager(ctx: QueryCtx, locationId: Id<"locations">) {
  const user = await getCurrentUser(ctx);
  if (!user) fail("UNAUTHENTICATED", "Not signed in");
  if (!(await can(ctx, user, "billing", "manage"))) fail("FORBIDDEN", "Only the billing office can change rates");
  if (!canAccessLocation(user, locationId)) fail("FORBIDDEN", "You can't manage this community");
  return user;
}

/** Load the standard Abbington rate sheet into an empty community rate card. */
export const seedDefaults = mutation({
  args: { locationId: v.id("locations") },
  handler: async (ctx, args) => {
    const user = await requireManager(ctx, args.locationId);
    const existing = await ctx.db.query("rate_card_items").withIndex("by_location", (q) => q.eq("locationId", args.locationId)).first();
    if (existing) fail("CONFLICT", "This community already has a rate card");
    for (const [i, row] of DEFAULT_RATE_CARD.entries()) {
      await ctx.db.insert("rate_card_items", { ...row, locationId: args.locationId, sortOrder: i, updatedBy: user._id });
    }
    return DEFAULT_RATE_CARD.length;
  },
});

export const save = mutation({
  args: {
    id: v.optional(v.id("rate_card_items")),
    locationId: v.id("locations"),
    group: rateGroupValidator,
    name: v.string(),
    minCents: v.number(),
    maxCents: v.optional(v.number()),
    isStartingAt: v.optional(v.boolean()),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireManager(ctx, args.locationId);
    const name = args.name.trim().slice(0, 80);
    if (!name) fail("BAD_REQUEST", "Enter a name");
    if (!isValidPriceCents(args.minCents)) fail("BAD_REQUEST", "Enter a price between $0 and $10,000");
    if (args.maxCents !== undefined && (!isValidPriceCents(args.maxCents) || args.maxCents < args.minCents)) {
      fail("BAD_REQUEST", "The top of the range must be at least the starting price");
    }
    const fields = {
      group: args.group, name, minCents: args.minCents,
      maxCents: args.maxCents !== undefined && args.maxCents > args.minCents ? args.maxCents : undefined,
      isStartingAt: args.isStartingAt || undefined, note: args.note?.trim().slice(0, 200) || undefined, updatedBy: user._id,
    };
    if (args.id) {
      const row = await ctx.db.get(args.id);
      if (!row || row.locationId !== args.locationId) fail("NOT_FOUND", "Rate not found");
      await ctx.db.patch(args.id, fields);
      await logAction(ctx, { action: "rate_card.update", resourceType: "rate_card_item", resourceId: args.id, description: `Updated rate ${name}` });
      return args.id;
    }
    const last = await ctx.db.query("rate_card_items").withIndex("by_location", (q) => q.eq("locationId", args.locationId)).take(200);
    const id = await ctx.db.insert("rate_card_items", { ...fields, locationId: args.locationId, sortOrder: last.length });
    await logAction(ctx, { action: "rate_card.create", resourceType: "rate_card_item", resourceId: id, description: `Added rate ${name}` });
    return id;
  },
});

export const remove = mutation({
  args: { id: v.id("rate_card_items") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.id);
    if (!row) fail("NOT_FOUND", "Rate not found");
    await requireManager(ctx, row.locationId);
    await ctx.db.delete(args.id);
    await logAction(ctx, { action: "rate_card.delete", resourceType: "rate_card_item", resourceId: args.id, description: `Removed rate ${row.name}` });
  },
});
