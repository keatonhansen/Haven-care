import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, defaultLocation, getCurrentUser, isCorporate } from "./locationScope.ts";
import { fail } from "./maintenanceAccess.ts";
import { logAction } from "./auditLog.ts";
import { FEATURES, effectiveFeatures, featureLabel, featureValidator, type FeatureKey } from "./featuresLogic.ts";

async function settingsFor(ctx: QueryCtx, locationId: Id<"locations"> | undefined) {
  // One row per feature at most, so this is bounded by the feature list
  return ctx.db
    .query("feature_settings")
    .withIndex("by_location_and_feature", (q) => q.eq("locationId", locationId))
    .take(FEATURES.length * 2);
}

/** Which sections are on for the community the signed-in person is working in. */
export const mine = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user?.role) return null;
    const requested = args.locationId ?? defaultLocation(user);
    const locationId = requested && canAccessLocation(user, requested) ? requested : undefined;
    const [company, community] = await Promise.all([
      settingsFor(ctx, undefined),
      locationId ? settingsFor(ctx, locationId) : Promise.resolve([]),
    ]);
    return effectiveFeatures(company, community);
  },
});

/** The switchboard for Settings: company defaults plus one community's choices. */
export const overview = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || (user.role !== "admin" && !isCorporate(user))) return null;
    const corporate = isCorporate(user);
    const locationId = args.locationId ?? user.locationId;
    if (locationId && !canAccessLocation(user, locationId)) return null;
    // Admins always manage their own community; corporate may also edit the company default
    if (!locationId && !corporate) return null;
    const [company, community, location] = await Promise.all([
      settingsFor(ctx, undefined),
      locationId ? settingsFor(ctx, locationId) : Promise.resolve([]),
      locationId ? ctx.db.get("locations", locationId) : Promise.resolve(null),
    ]);
    const companyMap = new Map(company.map((s) => [s.feature, s]));
    const communityMap = new Map(community.map((s) => [s.feature, s]));
    return {
      locationId: locationId ?? null,
      locationName: location?.name ?? null,
      canEditCompany: corporate,
      features: FEATURES.map((f) => {
        const own = communityMap.get(f.key);
        const def = companyMap.get(f.key);
        const companyOn = def?.enabled ?? true;
        const changed = locationId ? own : def;
        return {
          key: f.key,
          label: f.label,
          group: f.group,
          description: f.description,
          companyOn,
          enabled: locationId ? (own?.enabled ?? companyOn) : companyOn,
          overridden: !!locationId && !!own,
          updatedAt: changed?.updatedAt ?? null,
          updatedByName: changed?.updatedByName ?? null,
        };
      }),
    };
  },
});

/**
 * Turn a section on or off. With a community: that community only (admins: their own).
 * Without one: the company-wide default (corporate only). `enabled: null` clears a
 * community's choice so it follows the company default again.
 */
export const set = mutation({
  args: { locationId: v.optional(v.id("locations")), feature: featureValidator, enabled: v.union(v.boolean(), v.null()) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return fail("UNAUTHENTICATED", "Please sign in");
    const corporate = isCorporate(user);
    if (!corporate && user.role !== "admin") return fail("FORBIDDEN", "Only administrators can turn sections on or off");
    if (args.locationId) {
      if (!canAccessLocation(user, args.locationId)) return fail("FORBIDDEN", "You don't have access to that community");
    } else {
      if (!corporate) return fail("FORBIDDEN", "Only corporate can change the company-wide default");
      if (args.enabled === null) return fail("BAD_REQUEST", "Pick on or off for the company default");
    }

    const existing = await ctx.db
      .query("feature_settings")
      .withIndex("by_location_and_feature", (q) => q.eq("locationId", args.locationId).eq("feature", args.feature))
      .first();
    const where = args.locationId ? (await ctx.db.get("locations", args.locationId))?.name ?? "community" : "all communities (default)";
    const label = featureLabel(args.feature as FeatureKey);

    if (args.enabled === null) {
      if (existing) await ctx.db.delete("feature_settings", existing._id);
    } else {
      const fields = { enabled: args.enabled, updatedAt: new Date().toISOString(), updatedByName: user.name ?? user.email ?? "Admin" };
      if (existing) await ctx.db.patch("feature_settings", existing._id, fields);
      else await ctx.db.insert("feature_settings", { locationId: args.locationId, feature: args.feature, ...fields });
    }

    await logAction(ctx, {
      action: "update",
      resourceType: "feature_setting",
      resourceId: args.feature,
      resourceLabel: label,
      before: existing ? { enabled: existing.enabled } : undefined,
      after: { enabled: args.enabled },
      description: args.enabled === null
        ? `${label} at ${where} now follows the company default`
        : `Turned ${label} ${args.enabled ? "on" : "off"} for ${where}`,
    });
    return null;
  },
});
