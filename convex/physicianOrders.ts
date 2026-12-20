import { query, mutation } from "./residentServer";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, canAccessLocation } from "./locationScope.ts";
import { queueCosign } from "./medOversight.ts";
import { can } from "./permissionGuard.ts";
import { checkAllergy } from "./medRules.ts";

export const routeValidator = v.union(
  v.literal("oral"),
  v.literal("topical"),
  v.literal("injection"),
  v.literal("inhaled"),
  v.literal("other"),
);
export const medTypeValidator = v.union(v.literal("scheduled"), v.literal("prn"));

// Roles that get alerted about new orders / newly active meds
const ALERT_ROLES = new Set(["admin", "nursing", "clinical", "med_tech"]);

export async function requireClinicalUser(ctx: QueryCtx | MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  if (!(await can(ctx, user, "pharmacy_orders", "edit"))) {
    throw new ConvexError({ message: "You don't have access to pharmacy orders", code: "FORBIDDEN" });
  }
  return user;
}

// Unscoped orders/links (no location) are shared across locations
function canSee(user: Doc<"users">, locationId: Id<"locations"> | undefined) {
  return !locationId || canAccessLocation(user, locationId);
}

async function getAccessibleOrder(ctx: MutationCtx, user: Doc<"users">, id: Id<"physician_orders">) {
  const order = await ctx.db.get(id);
  if (!order || !canSee(user, order.locationId)) {
    throw new ConvexError({ message: "Order not found", code: "NOT_FOUND" });
  }
  return order;
}

/** Notify clinical staff at a location. Bounded read of that location's users. */
export async function notifyClinicalStaff(
  ctx: MutationCtx,
  locationId: Id<"locations"> | undefined,
  params: { title: string; body: string; leadId?: Id<"leads">; roles?: Set<string> },
) {
  if (!locationId) return;
  const roles = params.roles ?? ALERT_ROLES;
  const staff = await ctx.db
    .query("users")
    .withIndex("by_location", (q) => q.eq("locationId", locationId))
    .take(200);
  for (const u of staff) {
    if (!u.role || !roles.has(u.role) || u.isActive === false) continue;
    await ctx.db.insert("notifications", {
      userId: u._id,
      type: "physician_order",
      title: params.title,
      body: params.body,
      leadId: params.leadId,
    });
  }
}

// ─── Queries ──────────────────────────────────────────────────────────────────

const OPEN_STATUSES = ["received", "processing", "filled"] as const;
const CLOSED_STATUSES = ["delivered", "rejected"] as const;

export const listOrders = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireClinicalUser(ctx);
    const [open, closed] = await Promise.all([
      Promise.all(
        OPEN_STATUSES.map((s) =>
          ctx.db.query("physician_orders").withIndex("by_status", (q) => q.eq("status", s)).order("desc").take(200),
        ),
      ),
      Promise.all(
        CLOSED_STATUSES.map((s) =>
          ctx.db.query("physician_orders").withIndex("by_status", (q) => q.eq("status", s)).order("desc").take(25),
        ),
      ),
    ]);
    const orders = [...open.flat(), ...closed.flat()].filter((o) => canSee(user, o.locationId));

    const leadIds = [...new Set(orders.flatMap((o) => (o.leadId ? [o.leadId] : [])))];
    const leads = await Promise.all(leadIds.map((id) => ctx.db.get(id)));
    const leadMap = new Map(leads.flatMap((l) => (l ? [[l._id, l] as const] : [])));

    return Promise.all(
      orders.map(async (o) => {
        const lead = o.leadId ? leadMap.get(o.leadId) : undefined;
        return {
          ...o,
          residentName: lead ? `${lead.firstName} ${lead.lastName}` : null,
          unitNumber: lead?.unitNumber ?? null,
          orderFileUrl: o.orderFileStorageId ? await ctx.storage.getUrl(o.orderFileStorageId) : null,
        };
      }),
    );
  },
});

/** Current residents the user can match orders to */
export const residentOptions = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireClinicalUser(ctx);
    const residents = user.locationId && user.role !== "corporate"
      ? await ctx.db
          .query("leads")
          .withIndex("by_location_and_stage", (q) => q.eq("locationId", user.locationId).eq("stage", "moved_in"))
          .take(500)
      : await ctx.db.query("leads").withIndex("by_stage", (q) => q.eq("stage", "moved_in")).take(1000);
    return residents
      .filter((r) => canAccessLocation(user, r.locationId))
      .map((r) => ({
        _id: r._id,
        firstName: r.firstName,
        lastName: r.lastName,
        dateOfBirth: r.dateOfBirth ?? null,
        unitNumber: r.unitNumber ?? null,
      }))
      .sort((a, b) => a.lastName.localeCompare(b.lastName));
  },
});

export const listLinks = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireClinicalUser(ctx);
    const links = await ctx.db
      .query("physician_links")
      .withIndex("by_active", (q) => q.eq("isActive", true))
      .order("desc")
      .take(200);
    return links.filter((l) => canSee(user, l.locationId));
  },
});

// ─── Mutations: order workflow ────────────────────────────────────────────────

/** Staff-entered order (e.g. phoned or faxed in), already matched to a resident */
export const createStaffOrder = mutation({
  args: {
    leadId: v.id("leads"),
    physicianName: v.string(),
    medicationName: v.string(),
    dose: v.string(),
    route: routeValidator,
    frequency: v.string(),
    type: medTypeValidator,
    instructions: v.optional(v.string()),
    quantity: v.optional(v.string()),
    refills: v.optional(v.number()),
    // Rule 2.6: required (nurse/admin only) when the drug matches one of the resident's allergies
    allergyOverrideReason: v.optional(v.string()),
  },
  handler: async (ctx, { allergyOverrideReason, ...args }) => {
    const user = await requireClinicalUser(ctx);
    const lead = await ctx.db.get(args.leadId);
    if (!lead || !canAccessLocation(user, lead.locationId)) {
      throw new ConvexError({ message: "Resident not found", code: "NOT_FOUND" });
    }
    const now = new Date().toISOString();
    const overrideReason = await checkAllergy(ctx, user, lead, args.medicationName, allergyOverrideReason);
    return ctx.db.insert("physician_orders", {
      ...args,
      ...(overrideReason ? { allergyOverride: { leadId: lead._id, reason: overrideReason, by: user._id, at: now } } : {}),
      source: "staff",
      residentFirstName: lead.firstName,
      residentLastName: lead.lastName,
      residentDob: lead.dateOfBirth,
      status: "processing",
      submittedAt: now,
      matchedAt: now,
      matchedBy: user._id,
      locationId: lead.locationId,
    });
  },
});

export const matchResident = mutation({
  args: { id: v.id("physician_orders"), leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await requireClinicalUser(ctx);
    const order = await getAccessibleOrder(ctx, user, args.id);
    if (order.status !== "received" && order.status !== "processing") {
      throw new ConvexError({ message: "This order can no longer be re-matched", code: "CONFLICT" });
    }
    const lead = await ctx.db.get(args.leadId);
    if (!lead || !canAccessLocation(user, lead.locationId)) {
      throw new ConvexError({ message: "Resident not found", code: "NOT_FOUND" });
    }
    await ctx.db.patch(args.id, {
      leadId: lead._id,
      locationId: lead.locationId,
      status: "processing",
      matchedAt: new Date().toISOString(),
      matchedBy: user._id,
      // Re-matched to someone else: the pharmacy needs the corrected order on the next sheet
      sentToPharmacyAt: order.leadId === lead._id ? order.sentToPharmacyAt : undefined,
    });
  },
});

export const markFilled = mutation({
  args: { id: v.id("physician_orders") },
  handler: async (ctx, args) => {
    const user = await requireClinicalUser(ctx);
    const order = await getAccessibleOrder(ctx, user, args.id);
    if (order.status !== "processing" || !order.leadId) {
      throw new ConvexError({ message: "Match the order to a resident before filling", code: "BAD_REQUEST" });
    }
    await ctx.db.patch(args.id, { status: "filled", filledAt: new Date().toISOString(), filledBy: user._id });
  },
});

/** Delivered to the facility: the medication goes live on the resident's eMAR (or is restocked for refills) */
export const markDelivered = mutation({
  args: {
    id: v.id("physician_orders"),
    timeWindows: v.array(v.string()),
    // Doses on hand from this delivery; enables low-supply refill tracking
    dosesSupplied: v.optional(v.number()),
    // Rule 2.6: needed when the drug matches a resident allergy and nobody overrode it when the order was entered
    allergyOverrideReason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireClinicalUser(ctx);
    const order = await getAccessibleOrder(ctx, user, args.id);
    if (order.status !== "filled" || !order.leadId) {
      throw new ConvexError({ message: "Only filled orders can be delivered", code: "BAD_REQUEST" });
    }
    if (args.dosesSupplied !== undefined && (!Number.isInteger(args.dosesSupplied) || args.dosesSupplied < 0)) {
      throw new ConvexError({ message: "Doses supplied must be a whole number", code: "BAD_REQUEST" });
    }
    const now = new Date().toISOString();
    const lead = await ctx.db.get(order.leadId);
    const residentName = lead ? `${lead.firstName} ${lead.lastName}` : "a resident";

    // Refill: restock the existing medication instead of adding a duplicate
    const existing = order.refillOfMedicationId ? await ctx.db.get(order.refillOfMedicationId) : null;
    if (existing) {
      await ctx.db.patch(existing._id, {
        dosesRemaining: args.dosesSupplied === undefined
          ? existing.dosesRemaining
          : (existing.dosesRemaining ?? 0) + args.dosesSupplied,
        openRefillRequestId: undefined,
        prescriber: order.physicianName,
        isActive: true,
      });
      await ctx.db.patch(args.id, { status: "delivered", deliveredAt: now, deliveredBy: user._id, medicationId: existing._id });
      await notifyClinicalStaff(ctx, order.locationId, {
        title: "Medication refilled",
        body: `${order.medicationName} ${order.dose} for ${residentName} was restocked.`,
        leadId: order.leadId,
        roles: new Set(["med_tech", "nursing"]),
      });
      return;
    }

    if (order.type === "scheduled" && args.timeWindows.length === 0) {
      throw new ConvexError({ message: "Pick at least one administration time", code: "BAD_REQUEST" });
    }
    // A physician-portal order, or one re-matched to another resident, is checked against allergies here,
    // before it goes on the eMAR. An override given when staff entered the order for this resident still stands.
    if (lead && order.allergyOverride?.leadId !== lead._id) {
      await checkAllergy(ctx, user, lead, order.medicationName, args.allergyOverrideReason, order._id);
    }
    const medicationId = await ctx.db.insert("medications", {
      leadId: order.leadId,
      name: order.medicationName,
      dose: order.dose,
      route: order.route,
      frequency: order.frequency,
      type: order.type,
      timeWindows: order.type === "scheduled" ? args.timeWindows : [],
      instructions: order.instructions,
      prescriber: order.physicianName,
      startDate: now.slice(0, 10),
      isActive: true,
      dosesRemaining: args.dosesSupplied,
      sourceOrderId: order._id,
    });
    await ctx.db.patch(args.id, { status: "delivered", deliveredAt: now, deliveredBy: user._id, medicationId });
    // A med tech transcribing the order onto the eMAR needs a nurse's co-sign
    await queueCosign(ctx, user, { _id: medicationId, leadId: order.leadId, name: order.medicationName, dose: order.dose }, "added",
      `From ${order.physicianName}'s order: ${order.medicationName} ${order.dose}, ${order.frequency}`);

    await notifyClinicalStaff(ctx, order.locationId, {
      title: "New medication ready for med pass",
      body: `${order.medicationName} ${order.dose} for ${residentName} is now on the eMAR.`,
      leadId: order.leadId,
      roles: new Set(["med_tech", "nursing"]),
    });
  },
});

export const reject = mutation({
  args: { id: v.id("physician_orders"), reason: v.string() },
  handler: async (ctx, args) => {
    const user = await requireClinicalUser(ctx);
    const order = await getAccessibleOrder(ctx, user, args.id);
    if (order.status === "delivered") {
      throw new ConvexError({ message: "Delivered orders can't be rejected", code: "CONFLICT" });
    }
    await ctx.db.patch(args.id, { status: "rejected", rejectedReason: args.reason.trim() || "No reason given" });
    // A rejected refill order frees the medication so a new refill request can be raised
    if (order.refillOfMedicationId) {
      const med = await ctx.db.get(order.refillOfMedicationId);
      if (med && med.openRefillRequestId === order.refillRequestId) {
        await ctx.db.patch(med._id, { openRefillRequestId: undefined });
      }
    }
  },
});

// ─── Mutations: physician links ───────────────────────────────────────────────

export const createLink = mutation({
  args: {
    physicianName: v.string(),
    practiceName: v.optional(v.string()),
    email: v.optional(v.string()),
    phone: v.optional(v.string()),
    locationId: v.optional(v.id("locations")),
  },
  handler: async (ctx, args) => {
    const user = await requireClinicalUser(ctx);
    // Non-corporate staff can only create links for their own location
    const locationId = user.role === "corporate" ? args.locationId : user.locationId;
    if (!args.physicianName.trim()) {
      throw new ConvexError({ message: "Physician name is required", code: "BAD_REQUEST" });
    }
    const token = crypto.randomUUID();
    await ctx.db.insert("physician_links", {
      ...args,
      physicianName: args.physicianName.trim(),
      locationId,
      token,
      isActive: true,
      createdBy: user._id,
    });
    return token;
  },
});

export const deactivateLink = mutation({
  args: { id: v.id("physician_links") },
  handler: async (ctx, args) => {
    const user = await requireClinicalUser(ctx);
    const link = await ctx.db.get(args.id);
    if (!link || !canSee(user, link.locationId)) {
      throw new ConvexError({ message: "Link not found", code: "NOT_FOUND" });
    }
    await ctx.db.patch(args.id, { isActive: false });
  },
});
