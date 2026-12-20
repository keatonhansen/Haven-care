import { stableToken } from "./authIdentity";
import { mutation, query } from "./residentServer";
import { v } from "convex/values";
import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel.d.ts";
import { isFeatureOn, requireFeature } from "./featureGuard.ts";

/** Keeps only items whose community has campaigns turned on (checked once per community). */
async function withFeatureOn<T extends { locationId?: Id<"locations"> }>(ctx: QueryCtx, items: T[]): Promise<T[]> {
  const cache = new Map<string, boolean>();
  const kept: T[] = [];
  for (const item of items) {
    const key = item.locationId ?? "company";
    let on = cache.get(key);
    if (on === undefined) {
      on = await isFeatureOn(ctx, item.locationId, "campaigns");
      cache.set(key, on);
    }
    if (on) kept.push(item);
  }
  return kept;
}

async function getUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
    .unique();
}

const channelValidator = v.union(
  v.literal("event"),
  v.literal("digital_ad"),
  v.literal("print"),
  v.literal("direct_mail"),
  v.literal("referral_program"),
  v.literal("community_outreach"),
  v.literal("other"),
);

function canManageCampaigns(role: string | undefined): boolean {
  return role === "corporate" || role === "admin" || role === "sales" || role === "marketing";
}

export const list = query({
  args: { includeArchived: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return [];
    if (user.role !== "corporate" && !(await isFeatureOn(ctx, user.locationId, "campaigns"))) return [];

    const effectiveLocationId = user.role === "corporate" ? undefined : user.locationId;
    let campaigns = effectiveLocationId
      ? await ctx.db
          .query("campaigns")
          .withIndex("by_location", (q) => q.eq("locationId", effectiveLocationId))
          .collect()
      : await ctx.db.query("campaigns").collect();

    // Location staff should also see corporate-wide campaigns (no locationId set)
    if (effectiveLocationId) {
      const corporateWide = await ctx.db
        .query("campaigns")
        .withIndex("by_location", (q) => q.eq("locationId", undefined))
        .collect();
      campaigns = [...campaigns, ...corporateWide];
    }

    if (!args.includeArchived) {
      campaigns = campaigns.filter((c) => c.isActive !== false);
    }

    campaigns = await withFeatureOn(ctx, campaigns);

    return campaigns.sort((a, b) => b._creationTime - a._creationTime);
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    channel: channelValidator,
    startDate: v.optional(v.string()),
    endDate: v.optional(v.string()),
    budget: v.optional(v.number()),
    notes: v.optional(v.string()),
    locationId: v.optional(v.id("locations")),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    if (!canManageCampaigns(user.role)) {
      throw new ConvexError({ message: "Only sales, marketing, or admin can manage campaigns", code: "FORBIDDEN" });
    }
    if (args.budget !== undefined && args.budget < 0) {
      throw new ConvexError({ message: "Budget cannot be negative", code: "BAD_REQUEST" });
    }
    const locationId = user.role === "corporate" ? args.locationId : user.locationId;
    await requireFeature(ctx, locationId, "campaigns");
    return await ctx.db.insert("campaigns", {
      name: args.name,
      channel: args.channel,
      startDate: args.startDate,
      endDate: args.endDate,
      budget: args.budget,
      notes: args.notes,
      locationId,
      isActive: true,
      createdBy: user._id,
    });
  },
});

export const update = mutation({
  args: {
    id: v.id("campaigns"),
    name: v.optional(v.string()),
    channel: v.optional(channelValidator),
    startDate: v.optional(v.string()),
    endDate: v.optional(v.string()),
    budget: v.optional(v.number()),
    notes: v.optional(v.string()),
    isActive: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    if (!canManageCampaigns(user.role)) {
      throw new ConvexError({ message: "Only sales, marketing, or admin can manage campaigns", code: "FORBIDDEN" });
    }
    if (args.budget !== undefined && args.budget < 0) {
      throw new ConvexError({ message: "Budget cannot be negative", code: "BAD_REQUEST" });
    }
    const { id, ...rest } = args;
    const existing = await ctx.db.get(id);
    if (!existing) throw new ConvexError({ message: "Campaign not found", code: "NOT_FOUND" });
    await requireFeature(ctx, existing.locationId, "campaigns");
    await ctx.db.patch(id, rest);
  },
});

export const remove = mutation({
  args: { id: v.id("campaigns") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    if (!canManageCampaigns(user.role)) {
      throw new ConvexError({ message: "Only sales, marketing, or admin can manage campaigns", code: "FORBIDDEN" });
    }
    const existing = await ctx.db.get(args.id);
    if (!existing) throw new ConvexError({ message: "Campaign not found", code: "NOT_FOUND" });
    await requireFeature(ctx, existing.locationId, "campaigns");
    // Unlink any leads pointing at this campaign before deleting it (bounded per-campaign scan)
    const linkedLeads = await ctx.db
      .query("leads")
      .withIndex("by_campaign", (q) => q.eq("campaignId", args.id))
      .collect();
    for (const lead of linkedLeads) {
      await ctx.db.patch(lead._id, { campaignId: undefined });
    }
    await ctx.db.delete(args.id);
  },
});

// Performance summary per campaign: lead count, move-ins, conversion rate, cost-per-lead.
export const performance = query({
  args: {},
  handler: async (ctx): Promise<{
    campaignId: Id<"campaigns">;
    name: string;
    channel: string;
    budget: number | null;
    isActive: boolean;
    leadCount: number;
    moveInCount: number;
    conversionRate: number;
    costPerLead: number | null;
  }[]> => {
    const user = await getUser(ctx);
    if (!user) return [];
    const allowed = ["admin", "sales", "corporate", "marketing"];
    if (!allowed.includes(user.role ?? "")) {
      throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
    }

    const effectiveLocationId = user.role === "corporate" ? undefined : user.locationId;
    if (effectiveLocationId && !(await isFeatureOn(ctx, effectiveLocationId, "campaigns"))) return [];
    const allCampaigns = effectiveLocationId
      ? [
          ...(await ctx.db.query("campaigns").withIndex("by_location", (q) => q.eq("locationId", effectiveLocationId)).collect()),
          ...(await ctx.db.query("campaigns").withIndex("by_location", (q) => q.eq("locationId", undefined)).collect()),
        ]
      : await ctx.db.query("campaigns").collect();
    const campaigns = await withFeatureOn(ctx, allCampaigns);

    return Promise.all(
      campaigns.map(async (c) => {
        const leads = await ctx.db
          .query("leads")
          .withIndex("by_campaign", (q) => q.eq("campaignId", c._id))
          .collect();
        const leadCount = leads.length;
        const moveInCount = leads.filter((l) => l.stage === "moved_in" || l.stage === "moved_out").length;
        const conversionRate = leadCount > 0 ? Math.round((moveInCount / leadCount) * 100) : 0;
        const costPerLead = c.budget != null && leadCount > 0 ? Math.round((c.budget / leadCount) * 100) / 100 : null;
        return {
          campaignId: c._id,
          name: c.name,
          channel: c.channel,
          budget: c.budget ?? null,
          isActive: c.isActive !== false,
          leadCount,
          moveInCount,
          conversionRate,
          costPerLead,
        };
      }),
    );
  },
});
