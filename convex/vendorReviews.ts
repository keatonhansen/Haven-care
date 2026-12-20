import { mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, getCurrentUser, resolveLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { canEditMaintenance, fail, isDay, latestLoggableDay, requireLocation, requireUser } from "./maintenanceAccess.ts";
import { SUMMARY_WINDOW, poorCutoff, summarize, validateReview } from "./vendorReviewLogic.ts";

const ratingValidator = v.union(v.literal("good"), v.literal("fair"), v.literal("poor"));
const MAX_FLAGS = 20;

/** A vendor's recent reviews at the communities the viewer can see, newest first, plus a summary. */
export const forVendor = query({
  args: { vendorId: v.id("vendors") },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const rows = await ctx.db
      .query("vendor_reviews")
      .withIndex("by_vendor_and_date", (q) => q.eq("vendorId", args.vendorId))
      .order("desc")
      .take(SUMMARY_WINDOW * 3);
    const editor = canEditMaintenance(user);
    const reviews = rows
      .filter((r) => canAccessLocation(user, r.locationId))
      .slice(0, SUMMARY_WINDOW)
      .map((r) => ({ ...r, canDelete: editor || r.reviewedById === user._id }));
    return { reviews, summary: summarize(reviews) };
  },
});

/** Poor ratings from the last 30 days at a community, for the maintenance overview. */
export const recentPoor = query({
  args: { locationId: v.optional(v.id("locations")), today: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !isDay(args.today)) return [];
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return [];
    const cutoff = poorCutoff(args.today);
    return await ctx.db
      .query("vendor_reviews")
      .withIndex("by_location_and_rating_and_date", (q) =>
        q.eq("locationId", locationId).eq("rating", "poor").gte("visitDate", cutoff),
      )
      .order("desc")
      .take(MAX_FLAGS);
  },
});

export const add = mutation({
  args: {
    vendorId: v.id("vendors"),
    locationId: v.optional(v.id("locations")),
    visitDate: v.string(),
    rating: ratingValidator,
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const locationId = await requireLocation(ctx, user, args.locationId);
    const err = validateReview(args, latestLoggableDay());
    if (err) fail("BAD_REQUEST", err);
    const vendor = await ctx.db.get("vendors", args.vendorId);
    if (!vendor) return fail("NOT_FOUND", "Vendor not found");
    if (!vendor.isActive) fail("BAD_REQUEST", "This vendor is inactive");
    const notes = args.notes?.trim() || undefined;
    const id = await ctx.db.insert("vendor_reviews", {
      vendorId: vendor._id, vendorName: vendor.name, locationId, visitDate: args.visitDate, rating: args.rating, notes,
      reviewedById: user._id, reviewedByName: user.name ?? "Staff", reviewedAt: new Date().toISOString(),
    });
    await logAction(ctx, {
      action: "create", resourceType: "vendor_review", resourceId: id, resourceLabel: vendor.name,
      after: { visitDate: args.visitDate, rating: args.rating },
      description: `Rated ${vendor.name}'s ${args.visitDate} visit ${args.rating}`,
    });
    return id;
  },
});

export const remove = mutation({
  args: { id: v.id("vendor_reviews") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const review = await ctx.db.get("vendor_reviews", args.id);
    if (!review) return fail("NOT_FOUND", "Review not found");
    await requireLocation(ctx, user, review.locationId);
    if (review.reviewedById !== user._id && !canEditMaintenance(user)) {
      fail("FORBIDDEN", "Only the person who wrote it or an administrator can remove it");
    }
    await ctx.db.delete("vendor_reviews", args.id);
    await logAction(ctx, {
      action: "delete", resourceType: "vendor_review", resourceId: args.id, resourceLabel: review.vendorName,
      before: { visitDate: review.visitDate, rating: review.rating },
      description: `Removed a ${review.rating} rating for ${review.vendorName}`,
    });
    return null;
  },
});

/** Called when a vendor is deleted so its reviews don't point at nothing. */
export async function deleteVendorReviews(ctx: MutationCtx, vendorId: Id<"vendors">) {
  const rows = await ctx.db
    .query("vendor_reviews")
    .withIndex("by_vendor_and_date", (q) => q.eq("vendorId", vendorId))
    .take(1000);
  for (const r of rows) await ctx.db.delete("vendor_reviews", r._id);
}
