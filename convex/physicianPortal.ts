import { query, mutation } from "./_generated/server";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { Id } from "./_generated/dataModel.d.ts";
import { routeValidator, medTypeValidator, notifyClinicalStaff } from "./physicianOrders.ts";
import { createRefillOrder } from "./refills.ts";

// Public, no-login functions for the physician portal. Every call is authorized by
// the secret link token, and only exposes the minimum info about the link itself.

async function requireActiveLink(ctx: QueryCtx | MutationCtx, token: string) {
  const link = await ctx.db
    .query("physician_links")
    .withIndex("by_token", (q) => q.eq("token", token))
    .unique();
  if (!link || !link.isActive) {
    throw new ConvexError({ message: "This order link is invalid or has been turned off", code: "FORBIDDEN" });
  }
  return link;
}

export const getLink = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const link = await ctx.db
      .query("physician_links")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .unique();
    if (!link || !link.isActive) return null;
    const location = link.locationId ? await ctx.db.get(link.locationId) : null;
    return {
      physicianName: link.physicianName,
      practiceName: link.practiceName ?? null,
      locationName: location?.name ?? null,
    };
  },
});

export const generateUploadUrl = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requireActiveLink(ctx, args.token);
    return ctx.storage.generateUploadUrl();
  },
});

export const submitOrder = mutation({
  args: {
    token: v.string(),
    residentFirstName: v.string(),
    residentLastName: v.string(),
    residentDob: v.optional(v.string()),
    medicationName: v.string(),
    dose: v.string(),
    route: routeValidator,
    frequency: v.string(),
    type: medTypeValidator,
    instructions: v.optional(v.string()),
    quantity: v.optional(v.string()),
    refills: v.optional(v.number()),
    orderFileStorageId: v.optional(v.id("_storage")),
    orderFileName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const link = await requireActiveLink(ctx, args.token);
    const required = [args.residentFirstName, args.residentLastName, args.medicationName, args.dose, args.frequency];
    if (required.some((s) => !s.trim())) {
      throw new ConvexError({ message: "Please fill in all required fields", code: "BAD_REQUEST" });
    }
    const { token: _token, ...fields } = args;
    await ctx.db.insert("physician_orders", {
      ...fields,
      source: "portal",
      linkId: link._id,
      physicianName: link.physicianName,
      physicianPractice: link.practiceName,
      status: "received",
      submittedAt: new Date().toISOString(),
      locationId: link.locationId,
    });
    await notifyClinicalStaff(ctx, link.locationId, {
      title: "New physician order received",
      body: `${link.physicianName} sent an order for ${args.medicationName} (${args.residentFirstName} ${args.residentLastName}).`,
    });
  },
});

// ─── Refill requests addressed to this physician ──────────────────────────────

export const listRefillRequests = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const link = await ctx.db
      .query("physician_links")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .unique();
    if (!link || !link.isActive) return [];
    const requests = await ctx.db
      .query("refill_requests")
      .withIndex("by_link_and_status", (q) => q.eq("linkId", link._id).eq("status", "pending"))
      .take(100);
    return Promise.all(
      requests.map(async (r) => {
        const [lead, med] = await Promise.all([ctx.db.get(r.leadId), ctx.db.get(r.medicationId)]);
        // Only what the physician needs to sign the order
        return {
          _id: r._id,
          residentName: lead ? `${lead.firstName} ${lead.lastName}` : "Resident",
          residentDob: lead?.dateOfBirth ?? null,
          medicationName: r.medicationName,
          dose: r.dose,
          frequency: med?.frequency ?? "",
          route: med?.route ?? "other",
          dosesRemaining: med?.dosesRemaining ?? r.dosesRemainingAtRequest,
          requestedAt: r.requestedAt,
        };
      }),
    );
  },
});

async function requirePendingRequest(ctx: MutationCtx, token: string, id: Id<"refill_requests">) {
  const link = await requireActiveLink(ctx, token);
  const request = await ctx.db.get(id);
  if (!request || request.linkId !== link._id) {
    throw new ConvexError({ message: "Refill request not found", code: "NOT_FOUND" });
  }
  if (request.status !== "pending") {
    throw new ConvexError({ message: "This refill request was already answered", code: "CONFLICT" });
  }
  return { link, request };
}

export const approveRefill = mutation({
  args: {
    token: v.string(),
    id: v.id("refill_requests"),
    orderFileStorageId: v.optional(v.id("_storage")),
    orderFileName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { link, request } = await requirePendingRequest(ctx, args.token, args.id);
    await createRefillOrder(ctx, request, {
      source: "portal",
      orderFileStorageId: args.orderFileStorageId,
      orderFileName: args.orderFileName,
    });
    await notifyClinicalStaff(ctx, request.locationId, {
      title: "Refill approved",
      body: `${link.physicianName} signed a refill for ${request.medicationName} ${request.dose}. It's ready to fill.`,
      leadId: request.leadId,
    });
  },
});

export const declineRefill = mutation({
  args: { token: v.string(), id: v.id("refill_requests"), reason: v.string() },
  handler: async (ctx, args) => {
    const { link, request } = await requirePendingRequest(ctx, args.token, args.id);
    const reason = args.reason.trim() || "No reason given";
    // The medication keeps this request open so staff aren't re-asked on every dose
    await ctx.db.patch(request._id, { status: "declined", declinedReason: reason, resolvedAt: new Date().toISOString() });
    await notifyClinicalStaff(ctx, request.locationId, {
      title: "Refill declined",
      body: `${link.physicianName} declined the refill for ${request.medicationName}: ${reason}`,
      leadId: request.leadId,
    });
  },
});
