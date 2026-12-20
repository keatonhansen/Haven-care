import { stableToken } from "./authIdentity";
import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import { api } from "./_generated/api";
import { addDays, addWeeks, addMonths } from "date-fns";

async function getUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
    .unique();
}

const ORDER_TYPE_VALIDATOR = v.union(
  v.literal("laundry"),
  v.literal("phone_mount"),
  v.literal("tv_mount"),
  v.literal("general"),
  v.literal("plumbing"),
  v.literal("electrical"),
  v.literal("hvac"),
  v.literal("housekeeping"),
);

const PRIORITY_VALIDATOR = v.union(
  v.literal("low"),
  v.literal("normal"),
  v.literal("urgent"),
);

const RECURRENCE_VALIDATOR = v.union(
  v.literal("none"),
  v.literal("daily"),
  v.literal("weekly"),
  v.literal("biweekly"),
  v.literal("monthly"),
  v.literal("quarterly"),
);

export const RECURRENCE_LABELS: Record<string, string> = {
  none: "One-time",
  daily: "Daily",
  weekly: "Weekly",
  biweekly: "Every 2 Weeks",
  monthly: "Monthly",
  quarterly: "Quarterly",
};

/** Compute the next due date from a reference date */
function computeNextDue(recurrence: string, from: Date): Date | null {
  switch (recurrence) {
    case "daily":     return addDays(from, 1);
    case "weekly":    return addWeeks(from, 1);
    case "biweekly":  return addWeeks(from, 2);
    case "monthly":   return addMonths(from, 1);
    case "quarterly": return addMonths(from, 3);
    default:          return null;
  }
}

export const create = mutation({
  args: {
    title: v.string(),
    orderType: ORDER_TYPE_VALIDATOR,
    priority: PRIORITY_VALIDATOR,
    description: v.string(),
    location: v.optional(v.string()),
    vendorId: v.optional(v.id("vendors")),
    assignedTo: v.optional(v.id("users")),
    recurrence: RECURRENCE_VALIDATOR,
    dayOfWeek: v.optional(v.number()),
    dayOfMonth: v.optional(v.number()),
    nextDueDate: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<string> => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    return ctx.db.insert("work_order_templates", {
      ...args,
      isActive: true,
      createdBy: user._id,
    });
  },
});

export const update = mutation({
  args: {
    id: v.id("work_order_templates"),
    title: v.optional(v.string()),
    orderType: v.optional(ORDER_TYPE_VALIDATOR),
    priority: v.optional(PRIORITY_VALIDATOR),
    description: v.optional(v.string()),
    location: v.optional(v.string()),
    vendorId: v.optional(v.id("vendors")),
    assignedTo: v.optional(v.id("users")),
    recurrence: v.optional(RECURRENCE_VALIDATOR),
    dayOfWeek: v.optional(v.number()),
    dayOfMonth: v.optional(v.number()),
    nextDueDate: v.optional(v.string()),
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
  args: { id: v.id("work_order_templates") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    await ctx.db.delete(args.id);
  },
});

export const list = query({
  args: { activeOnly: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return [];
    const templates = await ctx.db.query("work_order_templates").collect();
    const filtered = args.activeOnly ? templates.filter((t) => t.isActive) : templates;

    // Resolve vendor names
    const vendorIds = [...new Set(filtered.map((t) => t.vendorId).filter(Boolean))];
    const vendorMap: Record<string, string> = {};
    for (const vid of vendorIds) {
      if (vid) {
        const v = await ctx.db.get(vid);
        if (v) vendorMap[vid] = v.name;
      }
    }

    return filtered.map((t) => ({
      ...t,
      vendorName: t.vendorId ? (vendorMap[t.vendorId] ?? null) : null,
    }));
  },
});

/** Manually trigger a template — creates a work order from it now */
export const triggerNow = mutation({
  args: { id: v.id("work_order_templates") },
  handler: async (ctx, args): Promise<string> => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });

    const template = await ctx.db.get(args.id);
    if (!template) throw new ConvexError({ message: "Template not found", code: "NOT_FOUND" });

    const now = new Date();
    const nextDue = computeNextDue(template.recurrence, now);

    const orderId = await ctx.runMutation(api.workOrders.create, {
      orderType: template.orderType,
      priority: template.priority,
      description: template.description,
      location: template.location,
      assignedTo: template.assignedTo,
      vendorId: template.vendorId,
      sendEmail: false,
    });

    // Update last triggered + next due
    await ctx.db.patch(args.id, {
      lastTriggeredAt: now.toISOString(),
      nextDueDate: nextDue ? nextDue.toISOString().slice(0, 10) : undefined,
    });

    return orderId;
  },
});
