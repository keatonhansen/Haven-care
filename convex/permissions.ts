import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, defaultLocation, getCurrentUser, isCorporate } from "./locationScope.ts";
import { fail } from "./maintenanceAccess.ts";
import { logAction } from "./auditLog.ts";
import {
  AREAS, LEVEL_LABELS, ROLE_KEYS, ROLE_LABELS, areaDef, areaValidator, canEditRole, choicesFor, clampLevel, defaultLevel,
  effectiveLevels, isOverrideActive, levelValidator, roleValidator, type AreaKey, type Level, type RoleKey,
} from "./permissionsLogic.ts";

// Bounded by roles × areas, so a full read is small
const MAX_ROWS = ROLE_KEYS.length * AREAS.length + 10;

async function rowsFor(ctx: QueryCtx, locationId: Id<"locations"> | undefined) {
  return ctx.db
    .query("role_permissions")
    .withIndex("by_location_and_role_and_area", (q) => q.eq("locationId", locationId))
    .take(MAX_ROWS);
}

/** Every personal override for one person (bounded by the number of areas). */
export async function personalRows(ctx: QueryCtx, userId: Id<"users">) {
  return ctx.db
    .query("staff_permissions")
    .withIndex("by_user_and_area", (q) => q.eq("userId", userId))
    .take(AREAS.length + 10);
}

/** The signed-in person's level in every area, for hiding buttons. The server still checks. */
export const mine = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user?.role || user.isActive === false) return null;
    const locationId = user.locationId;
    const [company, community, personal] = await Promise.all([
      rowsFor(ctx, undefined),
      locationId ? rowsFor(ctx, locationId) : Promise.resolve([]),
      user.role === "corporate" ? Promise.resolve([]) : personalRows(ctx, user._id),
    ]);
    const role = user.role as RoleKey;
    const merged = new Map(company.filter((r) => r.role === role).map((r) => [r.area, r.level]));
    for (const r of community) if (r.role === role) merged.set(r.area, r.level);
    const now = new Date().toISOString();
    for (const p of personal) if (isOverrideActive(p.expiresAt, now)) merged.set(p.area, p.level);
    return effectiveLevels(role, [...merged].map(([area, level]) => ({ area, level })));
  },
});

/** The grid for Settings: every role × area, for the company or one community. */
export const overview = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || (user.role !== "admin" && !isCorporate(user))) return null;
    const corporate = isCorporate(user);
    const locationId = corporate ? args.locationId : (args.locationId ?? defaultLocation(user));
    if (locationId && !canAccessLocation(user, locationId)) return null;
    if (!locationId && !corporate) return null;

    const [company, community, location] = await Promise.all([
      rowsFor(ctx, undefined),
      locationId ? rowsFor(ctx, locationId) : Promise.resolve([]),
      locationId ? ctx.db.get("locations", locationId) : Promise.resolve(null),
    ]);
    const key = (role: string, area: string) => `${role}:${area}`;
    const companyMap = new Map(company.map((r) => [key(r.role, r.area), r]));
    const communityMap = new Map(community.map((r) => [key(r.role, r.area), r]));

    return {
      locationId: locationId ?? null,
      locationName: location?.name ?? null,
      areas: AREAS.map((a) => {
        const means: Partial<Record<Level, string>> = a.means;
        return { key: a.key, label: a.label, group: a.group, choices: choicesFor(a.key), means };
      }),
      roles: ROLE_KEYS.map((role) => {
        let changes = 0;
        const levels = AREAS.map((a) => {
          const def = defaultLevel(role, a.key);
          const comp = companyMap.get(key(role, a.key));
          const own = locationId ? communityMap.get(key(role, a.key)) : undefined;
          const inherited = comp ? clampLevel(a.key, comp.level) : def;
          const level = own ? clampLevel(a.key, own.level) : inherited;
          const setHere = locationId ? !!own : !!comp;
          if (setHere) changes++;
          return { area: a.key, level, defaultLevel: def, inherited, setHere };
        });
        return { role, label: ROLE_LABELS[role], editable: canEditRole(user.role, role), changes, levels };
      }),
    };
  },
});

async function editor(ctx: QueryCtx, role: RoleKey, locationId: Id<"locations"> | undefined) {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Please sign in");
  if (user.role !== "admin" && !isCorporate(user)) return fail("FORBIDDEN", "Only administrators can change permissions");
  if (!canEditRole(user.role, role)) return fail("FORBIDDEN", role === "corporate" ? "The Corporate role always keeps its access" : "Only corporate can change the Admin role");
  if (locationId) {
    if (!canAccessLocation(user, locationId)) return fail("FORBIDDEN", "You don't have access to that community");
  } else if (!isCorporate(user)) {
    return fail("FORBIDDEN", "Only corporate can change the company-wide permissions");
  }
  return user;
}

async function whereLabel(ctx: QueryCtx, locationId: Id<"locations"> | undefined) {
  return locationId ? ((await ctx.db.get("locations", locationId))?.name ?? "community") : "all communities";
}

/** Set one role's level in one area. Matching the inherited level clears the change. */
export const set = mutation({
  args: { locationId: v.optional(v.id("locations")), role: roleValidator, area: areaValidator, level: levelValidator },
  handler: async (ctx, args) => {
    const user = await editor(ctx, args.role, args.locationId);
    const area = args.area as AreaKey;
    if (!choicesFor(area).includes(args.level)) fail("BAD_REQUEST", `${areaDef(area).label} can't be set to ${LEVEL_LABELS[args.level]}`);

    const existing = await ctx.db
      .query("role_permissions")
      .withIndex("by_location_and_role_and_area", (q) => q.eq("locationId", args.locationId).eq("role", args.role).eq("area", args.area))
      .first();
    // What this would fall back to with no row here
    const fallback: Level = args.locationId
      ? await companyLevel(ctx, args.role, area)
      : defaultLevel(args.role, area);
    const before = existing ? existing.level : fallback;
    if (before === args.level && (!existing || args.level !== fallback)) return null; // nothing changes

    if (args.level === fallback) {
      if (existing) await ctx.db.delete("role_permissions", existing._id);
    } else {
      const fields = { level: args.level, updatedAt: new Date().toISOString(), updatedByName: user.name ?? user.email ?? "Admin" };
      if (existing) await ctx.db.patch("role_permissions", existing._id, fields);
      else await ctx.db.insert("role_permissions", { locationId: args.locationId, role: args.role, area: args.area, ...fields });
    }

    const where = await whereLabel(ctx, args.locationId);
    await logAction(ctx, {
      action: "update",
      resourceType: "role_permission",
      resourceId: `${args.role}:${args.area}`,
      resourceLabel: `${ROLE_LABELS[args.role]} · ${areaDef(area).label}`,
      before: { level: before },
      after: { level: args.level },
      description: `${ROLE_LABELS[args.role]} can now ${LEVEL_LABELS[args.level].toLowerCase()} ${areaDef(area).label} at ${where} (was ${LEVEL_LABELS[before].toLowerCase()})`,
    });
    return null;
  },
});

async function companyLevel(ctx: QueryCtx, role: RoleKey, area: AreaKey): Promise<Level> {
  const row = await ctx.db
    .query("role_permissions")
    .withIndex("by_location_and_role_and_area", (q) => q.eq("locationId", undefined).eq("role", role).eq("area", area))
    .first();
  return row ? clampLevel(area, row.level) : defaultLevel(role, area);
}

/** Drop every change for one role here, so it goes back to the default (or the company setting). */
export const resetRole = mutation({
  args: { locationId: v.optional(v.id("locations")), role: roleValidator },
  handler: async (ctx, args) => {
    await editor(ctx, args.role, args.locationId);
    const rows = await ctx.db
      .query("role_permissions")
      .withIndex("by_location_and_role_and_area", (q) => q.eq("locationId", args.locationId).eq("role", args.role))
      .take(AREAS.length + 10);
    for (const r of rows) await ctx.db.delete("role_permissions", r._id);

    const where = await whereLabel(ctx, args.locationId);
    await logAction(ctx, {
      action: "update",
      resourceType: "role_permission",
      resourceId: args.role,
      resourceLabel: ROLE_LABELS[args.role],
      before: { changes: rows.length },
      after: { changes: 0 },
      description: `Reset ${ROLE_LABELS[args.role]} permissions to ${args.locationId ? "the company setting" : "the default"} at ${where}`,
    });
    return { removed: rows.length };
  },
});
