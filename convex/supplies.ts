import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, isCorporate, defaultLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { can } from "./permissionGuard.ts";
import type { Level } from "./permissionsLogic.ts";
import { STARTER_ITEMS, stockStatus, suggestedOrder, type StockStatus } from "./supplyLogic.ts";

// Department leads set up items and par levels; floor staff can count and receive
const MAX_ITEMS = 500;

const categoryValidator = v.union(
  v.literal("incontinence"), v.literal("medical"), v.literal("housekeeping"), v.literal("kitchen"), v.literal("other"),
);

const itemFields = {
  name: v.string(),
  category: categoryValidator,
  unit: v.string(),
  parLevel: v.number(),
  packSize: v.optional(v.number()),
  vendorName: v.optional(v.string()),
  vendorItemNumber: v.optional(v.string()),
  unitCost: v.optional(v.number()),
};

export type SupplyRow = Doc<"supply_items"> & {
  status: StockStatus;
  suggested: number;
  lastCountedByName: string | null;
};

async function requireUser(ctx: QueryCtx | MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  return user;
}

/** Corporate can pick any community; everyone else works in their own. */
function resolveLocation(user: Doc<"users">, requested: Id<"locations"> | undefined): Id<"locations"> {
  const locationId = isCorporate(user) ? requested ?? defaultLocation(user) : user.locationId;
  if (!locationId) throw new ConvexError({ message: "Choose a community first", code: "BAD_REQUEST" });
  return locationId;
}

async function requireItem(ctx: MutationCtx, user: Doc<"users">, itemId: Id<"supply_items">) {
  const item = await ctx.db.get(itemId);
  if (!item || !item.isActive) throw new ConvexError({ message: "Item not found", code: "NOT_FOUND" });
  if (!isCorporate(user) && item.locationId !== user.locationId) {
    throw new ConvexError({ message: "That item belongs to another community", code: "FORBIDDEN" });
  }
  return item;
}

async function requireRole(ctx: QueryCtx | MutationCtx, user: Doc<"users">, need: Level, what: string) {
  if (!(await can(ctx, user, "supplies", need))) throw new ConvexError({ message: `You don't have permission to ${what}`, code: "FORBIDDEN" });
}

function validateFields(f: { name: string; unit: string; parLevel: number; packSize?: number; unitCost?: number }) {
  if (!f.name.trim()) throw new ConvexError({ message: "Item name is required", code: "BAD_REQUEST" });
  if (!f.unit.trim()) throw new ConvexError({ message: "Unit is required", code: "BAD_REQUEST" });
  if (!Number.isInteger(f.parLevel) || f.parLevel < 0) throw new ConvexError({ message: "Par level must be a whole number", code: "BAD_REQUEST" });
  if (f.packSize !== undefined && (!Number.isInteger(f.packSize) || f.packSize < 1)) {
    throw new ConvexError({ message: "Pack size must be a whole number of at least 1", code: "BAD_REQUEST" });
  }
  if (f.unitCost !== undefined && (!Number.isFinite(f.unitCost) || f.unitCost < 0)) {
    throw new ConvexError({ message: "Cost can't be negative", code: "BAD_REQUEST" });
  }
}

const clean = (s?: string) => (s?.trim() ? s.trim() : undefined);

export const list = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args): Promise<{ locationId: Id<"locations"> | null; canManage: boolean; canCount: boolean; items: SupplyRow[] }> => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "supplies", "edit"))) return { locationId: null, canManage: false, canCount: false, items: [] };
    const canManage = await can(ctx, user, "supplies", "manage");
    const locationId = isCorporate(user) ? args.locationId ?? user.locationId : user.locationId;
    if (!locationId) return { locationId: null, canManage, canCount: true, items: [] };

    const items = await ctx.db
      .query("supply_items")
      .withIndex("by_location_and_active", (q) => q.eq("locationId", locationId).eq("isActive", true))
      .take(MAX_ITEMS);
    const counterIds = [...new Set(items.flatMap((i) => (i.lastCountedBy ? [i.lastCountedBy] : [])))];
    const counters = await Promise.all(counterIds.map((id) => ctx.db.get(id)));
    const names = new Map(counters.flatMap((u) => (u ? [[u._id, u.name ?? "Staff"] as const] : [])));

    return {
      locationId,
      canManage,
      canCount: true,
      items: items
        .map((i) => ({
          ...i,
          status: stockStatus(i.onHand, i.parLevel),
          suggested: suggestedOrder(i.onHand, i.parLevel, i.packSize),
          lastCountedByName: i.lastCountedBy ? names.get(i.lastCountedBy) ?? null : null,
        }))
        .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)),
    };
  },
});

export const create = mutation({
  args: { locationId: v.optional(v.id("locations")), onHand: v.number(), ...itemFields },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    await requireRole(ctx, user, "manage", "add supplies");
    const { locationId: requested, onHand, ...fields } = args;
    validateFields(fields);
    if (!Number.isInteger(onHand) || onHand < 0) throw new ConvexError({ message: "On hand must be a whole number", code: "BAD_REQUEST" });
    const locationId = resolveLocation(user, requested);
    const now = new Date().toISOString();
    const id = await ctx.db.insert("supply_items", {
      ...fields,
      name: fields.name.trim(),
      unit: fields.unit.trim(),
      vendorName: clean(fields.vendorName),
      vendorItemNumber: clean(fields.vendorItemNumber),
      locationId,
      onHand,
      lastCountedAt: now,
      lastCountedBy: user._id,
      isActive: true,
    });
    await logAction(ctx, { action: "create", resourceType: "supply_item", resourceId: id, resourceLabel: fields.name, description: `Added supply item ${fields.name}` });
    return id;
  },
});

export const update = mutation({
  args: { itemId: v.id("supply_items"), ...itemFields },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    await requireRole(ctx, user, "manage", "edit supplies");
    const { itemId, ...fields } = args;
    validateFields(fields);
    const item = await requireItem(ctx, user, itemId);
    await ctx.db.patch(itemId, {
      ...fields,
      name: fields.name.trim(),
      unit: fields.unit.trim(),
      vendorName: clean(fields.vendorName),
      vendorItemNumber: clean(fields.vendorItemNumber),
    });
    await logAction(ctx, {
      action: "update", resourceType: "supply_item", resourceId: itemId, resourceLabel: fields.name,
      before: { parLevel: item.parLevel }, after: { parLevel: fields.parLevel }, description: `Updated supply item ${fields.name}`,
    });
    return null;
  },
});

export const archive = mutation({
  args: { itemId: v.id("supply_items") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    await requireRole(ctx, user, "manage", "remove supplies");
    const item = await requireItem(ctx, user, args.itemId);
    await ctx.db.patch(args.itemId, { isActive: false });
    await logAction(ctx, { action: "delete", resourceType: "supply_item", resourceId: args.itemId, resourceLabel: item.name, description: `Removed supply item ${item.name}` });
    return null;
  },
});

/** Saves a whole walk-through count at once (only items that were actually entered). */
export const recordCounts = mutation({
  args: { counts: v.array(v.object({ itemId: v.id("supply_items"), onHand: v.number() })) },
  handler: async (ctx, args): Promise<{ saved: number }> => {
    const user = await requireUser(ctx);
    await requireRole(ctx, user, "edit", "count supplies");
    if (args.counts.length > MAX_ITEMS) throw new ConvexError({ message: "Too many items in one count", code: "BAD_REQUEST" });
    const now = new Date().toISOString();
    for (const c of args.counts) {
      if (!Number.isInteger(c.onHand) || c.onHand < 0) throw new ConvexError({ message: "Counts must be whole numbers", code: "BAD_REQUEST" });
      const item = await requireItem(ctx, user, c.itemId);
      await ctx.db.patch(item._id, { onHand: c.onHand, lastCountedAt: now, lastCountedBy: user._id });
      await ctx.db.insert("supply_movements", {
        itemId: item._id, locationId: item.locationId, kind: "count", quantity: c.onHand, before: item.onHand, after: c.onHand, byUser: user._id, at: now,
      });
    }
    return { saved: args.counts.length };
  },
});

/** A delivery arrived: add to on-hand without a full recount. */
export const receive = mutation({
  args: { itemId: v.id("supply_items"), quantity: v.number(), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    await requireRole(ctx, user, "edit", "receive supplies");
    if (!Number.isInteger(args.quantity) || args.quantity < 1) throw new ConvexError({ message: "Enter how many arrived", code: "BAD_REQUEST" });
    const item = await requireItem(ctx, user, args.itemId);
    const after = item.onHand + args.quantity;
    const now = new Date().toISOString();
    await ctx.db.patch(item._id, { onHand: after });
    await ctx.db.insert("supply_movements", {
      itemId: item._id, locationId: item.locationId, kind: "received", quantity: args.quantity, before: item.onHand, after, byUser: user._id, at: now, note: clean(args.note),
    });
    return { onHand: after };
  },
});

/** Seeds the common supply list for a community that has none yet. */
export const addStarterItems = mutation({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args): Promise<{ added: number }> => {
    const user = await requireUser(ctx);
    await requireRole(ctx, user, "manage", "add supplies");
    const locationId = resolveLocation(user, args.locationId);
    const existing = await ctx.db
      .query("supply_items")
      .withIndex("by_location_and_active", (q) => q.eq("locationId", locationId).eq("isActive", true))
      .first();
    if (existing) throw new ConvexError({ message: "This community already has supplies set up", code: "CONFLICT" });
    for (const s of STARTER_ITEMS) {
      await ctx.db.insert("supply_items", { ...s, locationId, onHand: 0, isActive: true });
    }
    await logAction(ctx, { action: "create", resourceType: "supply_item", description: `Added ${STARTER_ITEMS.length} starter supply items` });
    return { added: STARTER_ITEMS.length };
  },
});
