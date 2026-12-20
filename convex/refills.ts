import { query, mutation } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation } from "./locationScope.ts";
import { notifyClinicalStaff, requireClinicalUser } from "./physicianOrders.ts";

// When a tracked medication drops to this many doses, a refill request goes to the physician
export const REFILL_THRESHOLD = 10;

/** Find the portal link for a medication's prescriber: the original order's link, else a name match */
async function findPhysicianLink(ctx: MutationCtx, med: Doc<"medications">, locationId: Id<"locations"> | undefined) {
  if (med.sourceOrderId) {
    const order = await ctx.db.get(med.sourceOrderId);
    if (order?.linkId) {
      const link = await ctx.db.get(order.linkId);
      if (link?.isActive) return link;
    }
  }
  const prescriber = med.prescriber?.trim().toLowerCase();
  if (!prescriber) return null;
  const links = await ctx.db.query("physician_links").withIndex("by_active", (q) => q.eq("isActive", true)).take(200);
  return (
    links.find(
      (l) => l.physicianName.trim().toLowerCase() === prescriber && (!l.locationId || l.locationId === locationId),
    ) ?? null
  );
}

async function createRefillRequest(ctx: MutationCtx, med: Doc<"medications">, dosesRemaining: number) {
  const lead = await ctx.db.get(med.leadId);
  const locationId = lead?.locationId;
  const link = await findPhysicianLink(ctx, med, locationId);
  const requestId = await ctx.db.insert("refill_requests", {
    medicationId: med._id,
    leadId: med.leadId,
    locationId,
    linkId: link?._id,
    physicianName: link?.physicianName ?? med.prescriber ?? "Unknown physician",
    medicationName: med.name,
    dose: med.dose,
    dosesRemainingAtRequest: dosesRemaining,
    status: "pending",
    requestedAt: new Date().toISOString(),
  });
  await ctx.db.patch(med._id, { openRefillRequestId: requestId });
  const residentName = lead ? `${lead.firstName} ${lead.lastName}` : "a resident";
  await notifyClinicalStaff(ctx, locationId, {
    title: "Medication running low",
    body: `${med.name} ${med.dose} for ${residentName} has ${dosesRemaining} doses left. ${
      link ? `Refill request sent to ${link.physicianName}.` : "No portal link found, please contact the physician."
    }`,
    leadId: med.leadId,
  });
}

/**
 * Change a medication's on-hand count by delta (negative when a dose is given).
 * Untracked medications (dosesRemaining undefined) are ignored.
 * Auto-creates a refill request the first time the count crosses the threshold.
 */
export async function adjustSupply(ctx: MutationCtx, medicationId: Id<"medications">, delta: number) {
  const med = await ctx.db.get(medicationId);
  if (!med || med.dosesRemaining === undefined) return;
  const dosesRemaining = Math.max(0, med.dosesRemaining + delta);
  await ctx.db.patch(medicationId, { dosesRemaining });
  if (dosesRemaining <= REFILL_THRESHOLD && !med.openRefillRequestId && med.isActive) {
    await createRefillRequest(ctx, { ...med, dosesRemaining }, dosesRemaining);
  }
}

/** Build a pharmacy order (already matched to the resident) that refills an existing medication */
export async function createRefillOrder(
  ctx: MutationCtx,
  request: Doc<"refill_requests">,
  extra: { orderFileStorageId?: Id<"_storage">; orderFileName?: string; source: "portal" | "staff"; matchedBy?: Id<"users"> },
) {
  const med = await ctx.db.get(request.medicationId);
  const lead = await ctx.db.get(request.leadId);
  if (!med || !lead) throw new ConvexError({ message: "Medication no longer exists", code: "NOT_FOUND" });
  const sourceOrder = med.sourceOrderId ? await ctx.db.get(med.sourceOrderId) : null;
  const link = request.linkId ? await ctx.db.get(request.linkId) : null;
  const now = new Date().toISOString();
  const orderId = await ctx.db.insert("physician_orders", {
    source: extra.source,
    linkId: request.linkId,
    physicianName: request.physicianName,
    physicianPractice: link?.practiceName,
    residentFirstName: lead.firstName,
    residentLastName: lead.lastName,
    residentDob: lead.dateOfBirth,
    leadId: lead._id,
    medicationName: med.name,
    dose: med.dose,
    route: med.route,
    frequency: med.frequency,
    type: med.type,
    instructions: med.instructions,
    quantity: sourceOrder?.quantity,
    orderFileStorageId: extra.orderFileStorageId,
    orderFileName: extra.orderFileName,
    status: "processing",
    submittedAt: now,
    matchedAt: now,
    matchedBy: extra.matchedBy,
    locationId: lead.locationId,
    refillOfMedicationId: med._id,
    refillRequestId: request._id,
  });
  await ctx.db.patch(request._id, { status: "ordered", resolvedAt: now, orderId });
  return orderId;
}

// ─── Staff functions ──────────────────────────────────────────────────────────

export const listRequests = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireClinicalUser(ctx);
    const [pending, ordered, declined] = await Promise.all(
      (["pending", "ordered", "declined"] as const).map((s) =>
        ctx.db.query("refill_requests").withIndex("by_status", (q) => q.eq("status", s)).order("desc").take(s === "pending" ? 200 : 25),
      ),
    );
    const visible = [...pending, ...declined, ...ordered].filter((r) => !r.locationId || canAccessLocation(user, r.locationId));
    return Promise.all(
      visible.map(async (r) => {
        const [lead, med] = await Promise.all([ctx.db.get(r.leadId), ctx.db.get(r.medicationId)]);
        return {
          ...r,
          residentName: lead ? `${lead.firstName} ${lead.lastName}` : "Unknown resident",
          unitNumber: lead?.unitNumber ?? null,
          dosesRemaining: med?.dosesRemaining ?? null,
          hasPortalLink: !!r.linkId,
        };
      }),
    );
  },
});

async function getAccessibleRequest(ctx: MutationCtx, id: Id<"refill_requests">) {
  const user = await requireClinicalUser(ctx);
  const request = await ctx.db.get(id);
  if (!request || (request.locationId && !canAccessLocation(user, request.locationId))) {
    throw new ConvexError({ message: "Refill request not found", code: "NOT_FOUND" });
  }
  return { user, request };
}

/** Physician approved by phone/fax: staff create the refill order on their behalf */
export const createStaffRefillOrder = mutation({
  args: { id: v.id("refill_requests") },
  handler: async (ctx, args) => {
    const { user, request } = await getAccessibleRequest(ctx, args.id);
    if (request.status !== "pending" && request.status !== "declined") {
      throw new ConvexError({ message: "This refill has already been ordered", code: "CONFLICT" });
    }
    return createRefillOrder(ctx, request, { source: "staff", matchedBy: user._id });
  },
});

export const cancelRequest = mutation({
  args: { id: v.id("refill_requests") },
  handler: async (ctx, args) => {
    const { request } = await getAccessibleRequest(ctx, args.id);
    if (request.status === "ordered") {
      throw new ConvexError({ message: "This refill has already been ordered", code: "CONFLICT" });
    }
    await ctx.db.patch(request._id, { status: "cancelled", resolvedAt: new Date().toISOString() });
    const med = await ctx.db.get(request.medicationId);
    if (med?.openRefillRequestId === request._id) await ctx.db.patch(med._id, { openRefillRequestId: undefined });
  },
});

/** Set the on-hand count after a manual count or restock. null stops tracking. */
export const setDosesRemaining = mutation({
  args: { medicationId: v.id("medications"), dosesRemaining: v.union(v.number(), v.null()) },
  handler: async (ctx, args) => {
    const user = await requireClinicalUser(ctx);
    const med = await ctx.db.get(args.medicationId);
    const lead = med ? await ctx.db.get(med.leadId) : null;
    if (!med || !lead || !canAccessLocation(user, lead.locationId)) {
      throw new ConvexError({ message: "Medication not found", code: "NOT_FOUND" });
    }
    if (args.dosesRemaining === null) {
      await ctx.db.patch(med._id, { dosesRemaining: undefined });
      return;
    }
    if (!Number.isInteger(args.dosesRemaining) || args.dosesRemaining < 0) {
      throw new ConvexError({ message: "Enter a whole number of doses", code: "BAD_REQUEST" });
    }
    // Set the new count, then let adjustSupply decide whether a refill is due
    await ctx.db.patch(med._id, { dosesRemaining: args.dosesRemaining });
    await adjustSupply(ctx, med._id, 0);
  },
});
