import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, defaultLocation, getCurrentUser, isCorporate } from "./locationScope.ts";
import { fail } from "./maintenanceAccess.ts";
import { logAction } from "./auditLog.ts";
import { appliesToValidator, describeRule, effectiveRule, isIdleChoice, type AutoLockRule } from "./autoLockLogic.ts";

async function ruleRow(ctx: QueryCtx, locationId: Id<"locations"> | undefined) {
  return ctx.db
    .query("auto_lock_settings")
    .withIndex("by_location", (q) => q.eq("locationId", locationId))
    .first();
}

const toRule = (row: Doc<"auto_lock_settings"> | null): AutoLockRule | null =>
  row ? { idleMinutes: row.idleMinutes, appliesTo: row.appliesTo } : null;

/** The idle sign-out rule for the community the signed-in person is working in. */
export const mine = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args): Promise<AutoLockRule | null> => {
    const user = await getCurrentUser(ctx);
    if (!user?.role) return null;
    const requested = args.locationId ?? defaultLocation(user);
    const locationId = requested && canAccessLocation(user, requested) ? requested : undefined;
    const [company, community] = await Promise.all([
      ruleRow(ctx, undefined),
      locationId ? ruleRow(ctx, locationId) : Promise.resolve(null),
    ]);
    return effectiveRule(toRule(company), toRule(community));
  },
});

/** The rule shown in Settings: one community (or the company default) and who last changed it. */
export const overview = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || (user.role !== "admin" && !isCorporate(user))) return null;
    const corporate = isCorporate(user);
    const locationId = args.locationId ?? (corporate ? undefined : user.locationId);
    if (locationId && !canAccessLocation(user, locationId)) return null;
    if (!locationId && !corporate) return null;
    const [companyRow, ownRow, location] = await Promise.all([
      ruleRow(ctx, undefined),
      locationId ? ruleRow(ctx, locationId) : Promise.resolve(null),
      locationId ? ctx.db.get("locations", locationId) : Promise.resolve(null),
    ]);
    const companyRule = effectiveRule(toRule(companyRow), null);
    const changed = locationId ? ownRow : companyRow;
    return {
      locationId: locationId ?? null,
      locationName: location?.name ?? null,
      rule: effectiveRule(toRule(companyRow), toRule(ownRow)),
      companyRule,
      overridden: !!locationId && !!ownRow,
      updatedAt: changed?.updatedAt ?? null,
      updatedByName: changed?.updatedByName ?? null,
    };
  },
});

/**
 * Set the idle sign-out rule. With a community: that community (admins: their own).
 * Without one: the company default (corporate only). `rule: null` clears a community's
 * choice so it follows the company default again.
 */
export const set = mutation({
  args: {
    locationId: v.optional(v.id("locations")),
    rule: v.union(v.object({ idleMinutes: v.number(), appliesTo: appliesToValidator }), v.null()),
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return fail("UNAUTHENTICATED", "Please sign in");
    const corporate = isCorporate(user);
    if (!corporate && user.role !== "admin") return fail("FORBIDDEN", "Only administrators can change auto sign-out");
    if (args.locationId) {
      if (!canAccessLocation(user, args.locationId)) return fail("FORBIDDEN", "You don't have access to that community");
    } else {
      if (!corporate) return fail("FORBIDDEN", "Only corporate can change the company-wide default");
      if (args.rule === null) return fail("BAD_REQUEST", "Pick a time for the company default");
    }
    if (args.rule && !isIdleChoice(args.rule.idleMinutes)) return fail("BAD_REQUEST", "Pick one of the listed idle times");

    const existing = await ruleRow(ctx, args.locationId);
    const where = args.locationId ? (await ctx.db.get("locations", args.locationId))?.name ?? "community" : "all communities (default)";

    if (args.rule === null) {
      if (existing) await ctx.db.delete("auto_lock_settings", existing._id);
    } else {
      const fields = { ...args.rule, updatedAt: new Date().toISOString(), updatedByName: user.name ?? user.email ?? "Admin" };
      if (existing) await ctx.db.patch("auto_lock_settings", existing._id, fields);
      else await ctx.db.insert("auto_lock_settings", { locationId: args.locationId, ...fields });
    }

    await logAction(ctx, {
      action: "update",
      resourceType: "auto_lock_setting",
      resourceId: args.locationId ?? "company",
      resourceLabel: "Auto sign-out",
      before: existing ? { idleMinutes: existing.idleMinutes, appliesTo: existing.appliesTo } : undefined,
      after: args.rule ?? undefined,
      description: args.rule === null
        ? `Auto sign-out at ${where} now follows the company default`
        : `Auto sign-out for ${where}: ${describeRule(args.rule)}`,
    });
    return null;
  },
});
