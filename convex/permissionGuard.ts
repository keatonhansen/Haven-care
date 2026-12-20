import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { fail } from "./maintenanceAccess.ts";
import { atLeast, defaultLevel, clampLevel, isOverrideActive, ROLE_KEYS, type AreaKey, type Level, type RoleKey } from "./permissionsLogic.ts";

type Ctx = QueryCtx | MutationCtx;

const isRole = (r: string | undefined): r is RoleKey => !!r && (ROLE_KEYS as readonly string[]).includes(r);

async function saved(ctx: Ctx, locationId: Id<"locations"> | undefined, role: RoleKey, area: AreaKey) {
  return ctx.db
    .query("role_permissions")
    .withIndex("by_location_and_role_and_area", (q) => q.eq("locationId", locationId).eq("role", role).eq("area", area))
    .first();
}

/**
 * A role's level in one area at one community: that community's choice, else the
 * company-wide choice, else the built-in default.
 */
export async function roleLevel(ctx: Ctx, role: RoleKey, area: AreaKey, locationId: Id<"locations"> | undefined): Promise<Level> {
  if (locationId) {
    const own = await saved(ctx, locationId, role, area);
    if (own) return clampLevel(area, own.level);
  }
  const company = await saved(ctx, undefined, role, area);
  return company ? clampLevel(area, company.level) : defaultLevel(role, area);
}

/** One person's active override in an area, if any. */
export async function personalLevel(ctx: Ctx, userId: Id<"users">, area: AreaKey): Promise<Level | null> {
  const row = await ctx.db
    .query("staff_permissions")
    .withIndex("by_user_and_area", (q) => q.eq("userId", userId).eq("area", area))
    .first();
  if (!row || !isOverrideActive(row.expiresAt, new Date().toISOString())) return null;
  return clampLevel(area, row.level);
}

/**
 * The signed-in person's level, using the community they belong to (corporate: company-wide).
 * A personal override replaces the role's level while it lasts. Corporate is never overridden.
 */
export async function levelFor(ctx: Ctx, user: Doc<"users"> | null | undefined, area: AreaKey): Promise<Level> {
  if (!user || !isRole(user.role) || user.isActive === false) return "none";
  if (user.role !== "corporate") {
    const own = await personalLevel(ctx, user._id, area);
    if (own) return own;
  }
  return roleLevel(ctx, user.role, area, user.locationId);
}

export async function can(ctx: Ctx, user: Doc<"users"> | null | undefined, area: AreaKey, need: Level): Promise<boolean> {
  return atLeast(await levelFor(ctx, user, area), need);
}

/** Throws FORBIDDEN unless the person has at least `need` in the area. Enforced on the server. */
export async function requireLevel(ctx: Ctx, user: Doc<"users">, area: AreaKey, need: Level, message: string): Promise<void> {
  if (!(await can(ctx, user, area, need))) fail("FORBIDDEN", message);
}

/** Staff at one community who have at least `need` in an area (for alerts). */
export async function rolesWith(ctx: Ctx, area: AreaKey, need: Level, locationId: Id<"locations"> | undefined): Promise<Set<RoleKey>> {
  const out = new Set<RoleKey>();
  for (const role of ROLE_KEYS) {
    if (atLeast(await roleLevel(ctx, role, area, locationId), need)) out.add(role);
  }
  return out;
}
