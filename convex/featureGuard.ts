import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel.d.ts";
import { fail } from "./maintenanceAccess.ts";
import { featureLabel, type FeatureKey } from "./featuresLogic.ts";

async function setting(ctx: QueryCtx | MutationCtx, locationId: Id<"locations"> | undefined, feature: FeatureKey) {
  return ctx.db
    .query("feature_settings")
    .withIndex("by_location_and_feature", (q) => q.eq("locationId", locationId).eq("feature", feature))
    .first();
}

/** Whether a section is on for a community: its own choice, else the company default, else on. */
export async function isFeatureOn(ctx: QueryCtx | MutationCtx, locationId: Id<"locations"> | undefined, feature: FeatureKey): Promise<boolean> {
  if (locationId) {
    const own = await setting(ctx, locationId, feature);
    if (own) return own.enabled;
  }
  const company = await setting(ctx, undefined, feature);
  return company?.enabled ?? true;
}

/** Blocks reads and writes for a section that's turned off, even if someone calls the server directly. */
export async function requireFeature(ctx: QueryCtx | MutationCtx, locationId: Id<"locations"> | undefined, feature: FeatureKey): Promise<void> {
  if (!(await isFeatureOn(ctx, locationId, feature))) {
    fail("FORBIDDEN", `${featureLabel(feature)} is turned off for this community`);
  }
}
