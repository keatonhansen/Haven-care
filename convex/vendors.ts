import { stableToken } from "./authIdentity";
import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel.d.ts";
import { deleteVendorReviews } from "./vendorReviews.ts";

async function getUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
    .unique();
}

export const CATEGORY_LABELS: Record<string, string> = {
  plumbing: "Plumbing",
  electrical: "Electrical",
  hvac: "HVAC",
  general: "General Maintenance",
  landscaping: "Landscaping",
  pest_control: "Pest Control",
  cleaning: "Cleaning",
  security: "Security",
  it: "IT / Technology",
  other: "Other",
};

const CATEGORY_VALIDATOR = v.union(
  v.literal("plumbing"),
  v.literal("electrical"),
  v.literal("hvac"),
  v.literal("general"),
  v.literal("landscaping"),
  v.literal("pest_control"),
  v.literal("cleaning"),
  v.literal("security"),
  v.literal("it"),
  v.literal("other"),
);

export const create = mutation({
  args: {
    name: v.string(),
    category: CATEGORY_VALIDATOR,
    contactName: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    website: v.optional(v.string()),
    address: v.optional(v.string()),
    notes: v.optional(v.string()),
    isPreferred: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    return ctx.db.insert("vendors", {
      ...args,
      isPreferred: args.isPreferred ?? false,
      isActive: true,
      createdBy: user._id,
    });
  },
});

export const update = mutation({
  args: {
    id: v.id("vendors"),
    name: v.optional(v.string()),
    category: v.optional(CATEGORY_VALIDATOR),
    contactName: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    website: v.optional(v.string()),
    address: v.optional(v.string()),
    notes: v.optional(v.string()),
    isPreferred: v.optional(v.boolean()),
    isActive: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const { id, ...fields } = args;
    await ctx.db.patch(id, fields);
  },
});

export const remove = mutation({
  args: { id: v.id("vendors") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    await deleteVendorReviews(ctx, args.id);
    await ctx.db.delete(args.id);
  },
});

export const list = query({
  args: {
    category: v.optional(CATEGORY_VALIDATOR),
    activeOnly: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return [];
    let vendors: Doc<"vendors">[];
    if (args.category) {
      vendors = await ctx.db
        .query("vendors")
        .withIndex("by_category", (q) => q.eq("category", args.category!))
        .collect();
    } else {
      vendors = await ctx.db.query("vendors").collect();
    }
    if (args.activeOnly) vendors = vendors.filter((v) => v.isActive);
    return vendors.sort((a, b) => {
      // preferred first, then alphabetical
      if (a.isPreferred !== b.isPreferred) return a.isPreferred ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  },
});

export const getById = query({
  args: { id: v.id("vendors") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return null;
    return ctx.db.get(args.id);
  },
});

export const spendSummary = query({
  args: { vendorId: v.id("vendors") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return null;
    const orders = await ctx.db
      .query("work_orders")
      .withIndex("by_vendor", (q) => q.eq("vendorId", args.vendorId))
      .collect();
    const total = orders.reduce((s, o) => s + (o.cost ?? 0), 0);
    const completed = orders.filter((o) => o.status === "completed");
    return { totalOrders: orders.length, totalSpend: total, completedOrders: completed.length };
  },
});
