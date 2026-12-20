import { opsMutation as mutation, opsQuery as query } from "./residentServer";
import { v } from "convex/values";
import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { internal } from "./_generated/api";
import { getCurrentUser, isCorporate, canAccessLocation } from "./locationScope.ts";
import { suggestCharge, withdrawSuggestions } from "./chargeSuggestions.ts";
import { communityDay, workOrderItemName } from "./chargeLogic.ts";

async function getUser(ctx: QueryCtx | MutationCtx) {
  return getCurrentUser(ctx);
}

// Work orders linked to a lead belong to that lead's location. Facility-wide orders
// (no leadId) carry their own locationId, set explicitly at creation time.
function canAccessWorkOrder(user: Doc<"users">, order: Doc<"work_orders">): boolean {
  if (isCorporate(user)) return true;
  return canAccessLocation(user, order.locationId);
}

async function resolveLocationId(
  ctx: MutationCtx,
  user: Doc<"users">,
  args: { leadId?: Id<"leads">; locationId?: Id<"locations"> },
): Promise<Id<"locations"> | undefined> {
  if (args.leadId) {
    const lead = await ctx.db.get(args.leadId);
    return lead?.locationId;
  }
  if (args.locationId) return args.locationId;
  return user.locationId;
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

const STATUS_VALIDATOR = v.union(
  v.literal("open"),
  v.literal("in_progress"),
  v.literal("completed"),
  v.literal("cancelled"),
);

export const ORDER_TYPE_LABELS: Record<string, string> = {
  laundry: "Laundry Service",
  phone_mount: "Phone Mount",
  tv_mount: "TV Mount",
  general: "General Maintenance",
  plumbing: "Plumbing",
  electrical: "Electrical",
  hvac: "HVAC",
  housekeeping: "Housekeeping",
};

export const create = mutation({
  args: {
    leadId: v.optional(v.id("leads")),
    locationId: v.optional(v.id("locations")),
    residentName: v.optional(v.string()),
    unitNumber: v.optional(v.string()),
    orderType: ORDER_TYPE_VALIDATOR,
    location: v.optional(v.string()),
    priority: PRIORITY_VALIDATOR,
    description: v.string(),
    dueDate: v.optional(v.string()),
    assignedTo: v.optional(v.id("users")),
    photoStorageId: v.optional(v.id("_storage")),
    sendEmail: v.optional(v.boolean()),
    vendorId: v.optional(v.id("vendors")),
    cost: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<string> => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });

    const locationId = await resolveLocationId(ctx, user, args);
    if (!locationId) {
      throw new ConvexError({ message: "A location is required for this work order", code: "BAD_REQUEST" });
    }

    // If leadId provided, pull name/unit from lead
    let residentName = args.residentName;
    let unitNumber = args.unitNumber;
    if (args.leadId) {
      const lead = await ctx.db.get(args.leadId);
      if (lead) {
        residentName ??= `${lead.firstName} ${lead.lastName}`;
        unitNumber ??= lead.unitNumber;
      }
    }

    const { sendEmail: _sendEmail, locationId: _ignored, ...rest } = args;

    const orderId = await ctx.db.insert("work_orders", {
      ...rest,
      locationId,
      residentName,
      unitNumber,
      status: "open",
      createdBy: user._id,
    });

    // Notify maintenance/admin at the same location (and corporate) in-app
    const maintenanceUsers = await ctx.db
      .query("users")
      .collect()
      .then((all) =>
        all.filter(
          (u) =>
            (u.role === "maintenance" || u.role === "admin" || u.role === "corporate") &&
            (u.role === "corporate" || u.locationId === locationId),
        ),
      );

    const label = ORDER_TYPE_LABELS[args.orderType] ?? args.orderType;
    const notifTitle = `New Work Order: ${label}`;
    const notifBody = residentName
      ? `For ${residentName}${unitNumber ? ` — Unit ${unitNumber}` : ""} | ${args.priority.toUpperCase()} priority`
      : `Priority: ${args.priority} | ${args.description.slice(0, 80)}`;

    for (const mu of maintenanceUsers) {
      await ctx.db.insert("notifications", {
        userId: mu._id,
        type: "work_order",
        title: notifTitle,
        body: notifBody,
        leadId: args.leadId,
        workOrderId: orderId,
        createdBy: user._id,
      });
    }

    // Send email alert if configured
    if (args.sendEmail !== false) {
      const [maintenanceEmail, senderEmail] = await Promise.all([
        ctx.db.query("app_settings").withIndex("by_key", (q) => q.eq("key", "maintenance_email")).unique(),
        ctx.db.query("app_settings").withIndex("by_key", (q) => q.eq("key", "sender_email")).unique(),
      ]);

      if (maintenanceEmail?.value && senderEmail?.value) {
        await ctx.scheduler.runAfter(0, internal.email.sendWorkOrderNotification, {
          maintenanceEmail: maintenanceEmail.value,
          senderEmail: senderEmail.value,
          orderId: orderId,
          orderType: args.orderType,
          orderTypeLabel: label,
          residentName: residentName ?? "Unknown",
          unitNumber: unitNumber,
          priority: args.priority,
          description: args.description,
          location: args.location,
          createdBy: user.name ?? user.email ?? "Staff",
        });
      }
    }

    return orderId;
  },
});

export const update = mutation({
  args: {
    id: v.id("work_orders"),
    orderType: v.optional(ORDER_TYPE_VALIDATOR),
    location: v.optional(v.string()),
    priority: v.optional(PRIORITY_VALIDATOR),
    description: v.optional(v.string()),
    dueDate: v.optional(v.string()),
    assignedTo: v.optional(v.id("users")),
    residentName: v.optional(v.string()),
    unitNumber: v.optional(v.string()),
    photoStorageId: v.optional(v.id("_storage")),
    vendorId: v.optional(v.id("vendors")),
    cost: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const existing = await ctx.db.get(args.id);
    if (!existing) throw new ConvexError({ message: "Work order not found", code: "NOT_FOUND" });
    if (!canAccessWorkOrder(user, existing)) {
      throw new ConvexError({ message: "Not authorized for this location", code: "FORBIDDEN" });
    }
    const { id, ...fields } = args;
    await ctx.db.patch(id, fields);
  },
});

export const list = query({
  args: {
    status: v.optional(STATUS_VALIDATOR),
    assignedTo: v.optional(v.id("users")),
    limit: v.optional(v.number()),
    // Corporate can optionally filter down to a single location. Ignored for location staff.
    locationId: v.optional(v.id("locations")),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return [];

    let orders;
    if (args.status) {
      orders = await ctx.db
        .query("work_orders")
        .withIndex("by_status", (q) => q.eq("status", args.status!))
        .order("desc")
        .take(args.limit ?? 100);
    } else if (args.assignedTo) {
      orders = await ctx.db
        .query("work_orders")
        .withIndex("by_assigned", (q) => q.eq("assignedTo", args.assignedTo!))
        .order("desc")
        .take(args.limit ?? 100);
    } else {
      orders = await ctx.db
        .query("work_orders")
        .order("desc")
        .take(args.limit ?? 100);
    }

    orders = orders.filter((o) => canAccessWorkOrder(user, o));
    if (isCorporate(user) && args.locationId) {
      orders = orders.filter((o) => o.locationId === args.locationId);
    }

    // Resolve assignee names
    const assigneeIds = [...new Set(orders.map((o) => o.assignedTo).filter(Boolean))];
    const assigneeMap: Record<string, string> = {};
    for (const id of assigneeIds) {
      if (id) {
        const u = await ctx.db.get(id);
        if (u) assigneeMap[id] = u.name ?? u.email ?? "Staff";
      }
    }

    return orders.map((o) => ({
      ...o,
      assigneeName: o.assignedTo ? (assigneeMap[o.assignedTo] ?? null) : null,
    }));
  },
});

export const listForLead = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return [];
    const orders = await ctx.db
      .query("work_orders")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .order("desc")
      .collect();
    return orders.filter((o) => canAccessWorkOrder(user, o));
  },
});

export const getById = query({
  args: { id: v.id("work_orders") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return null;
    const order = await ctx.db.get(args.id);
    if (!order) return null;
    if (!canAccessWorkOrder(user, order)) return null;
    const assignee = order.assignedTo ? await ctx.db.get(order.assignedTo) : null;
    const creator = await ctx.db.get(order.createdBy);
    return {
      ...order,
      assigneeName: assignee?.name ?? assignee?.email ?? null,
      creatorName: creator?.name ?? creator?.email ?? "Staff",
      photoUrl: order.photoStorageId
        ? await ctx.storage.getUrl(order.photoStorageId)
        : null,
    };
  },
});

export const updateStatus = mutation({
  args: {
    id: v.id("work_orders"),
    status: STATUS_VALIDATOR,
    completionNote: v.optional(v.string()),
    billResident: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const existing = await ctx.db.get(args.id);
    if (!existing) throw new ConvexError({ message: "Work order not found", code: "NOT_FOUND" });
    if (!canAccessWorkOrder(user, existing)) {
      throw new ConvexError({ message: "Not authorized for this location", code: "FORBIDDEN" });
    }

    const now = new Date().toISOString();
    const completedAt = args.status === "completed" ? now : undefined;
    const billResident = args.status === "completed" && args.billResident === true && !!existing.leadId;

    await ctx.db.patch(args.id, {
      status: args.status,
      ...(completedAt ? { completedAt } : {}),
      ...(args.completionNote ? { completionNote: args.completionNote } : {}),
      ...(billResident ? { billResident: true } : {}),
    });

    if (billResident && existing.leadId) {
      // Cost on the work order is in dollars; without one, the price list rate is used
      await suggestCharge(ctx, user, {
        leadId: existing.leadId, source: "work_order", sourceId: existing._id,
        itemName: workOrderItemName(existing.orderType), fallbackCategory: "maintenance", quantity: 1,
        unitPriceCents: existing.cost !== undefined ? Math.round(existing.cost * 100) : undefined,
        serviceDate: communityDay(now), detail: existing.description,
      });
    }
  },
});

export const assign = mutation({
  args: {
    id: v.id("work_orders"),
    assignedTo: v.optional(v.id("users")),
    dueDate: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const existing = await ctx.db.get(args.id);
    if (!existing) throw new ConvexError({ message: "Work order not found", code: "NOT_FOUND" });
    if (!canAccessWorkOrder(user, existing)) {
      throw new ConvexError({ message: "Not authorized for this location", code: "FORBIDDEN" });
    }
    await ctx.db.patch(args.id, {
      assignedTo: args.assignedTo,
      dueDate: args.dueDate,
    });
  },
});

export const remove = mutation({
  args: { id: v.id("work_orders") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const existing = await ctx.db.get(args.id);
    if (!existing) throw new ConvexError({ message: "Work order not found", code: "NOT_FOUND" });
    if (!canAccessWorkOrder(user, existing)) {
      throw new ConvexError({ message: "Not authorized for this location", code: "FORBIDDEN" });
    }
    await ctx.db.delete(args.id);
    await withdrawSuggestions(ctx, "work_order", args.id);
  },
});

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    return ctx.storage.generateUploadUrl();
  },
});

export const getSummary = query({
  args: {},
  handler: async (ctx) => {
    const user = await getUser(ctx);
    if (!user) return null;

    const [open, inProgress] = await Promise.all([
      ctx.db.query("work_orders").withIndex("by_status", (q) => q.eq("status", "open")).collect(),
      ctx.db.query("work_orders").withIndex("by_status", (q) => q.eq("status", "in_progress")).collect(),
    ]);

    const scopedOpen = open.filter((o) => canAccessWorkOrder(user, o));
    const scopedInProgress = inProgress.filter((o) => canAccessWorkOrder(user, o));

    const today = new Date().toISOString().slice(0, 10);
    const urgentCount = [...scopedOpen, ...scopedInProgress].filter((o) => o.priority === "urgent").length;
    const overdueCount = [...scopedOpen, ...scopedInProgress].filter(
      (o) => o.dueDate && o.dueDate < today,
    ).length;

    return {
      open: scopedOpen.length,
      inProgress: scopedInProgress.length,
      urgent: urgentCount,
      overdue: overdueCount,
    };
  },
});
