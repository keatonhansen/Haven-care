import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, getCurrentUser, isCorporate } from "./locationScope.ts";
import { fail } from "./maintenanceAccess.ts";
import { logAction } from "./auditLog.ts";
import { personalRows } from "./permissions.ts";
import {
  AREAS, LEVEL_LABELS, REASON_MAX, ROLE_KEYS, areaDef, areaValidator, canEditRole, choicesFor, clampLevel, defaultLevel,
  isOverrideActive, levelValidator, type AreaKey, type Level, type RoleKey,
} from "./permissionsLogic.ts";

type Ctx = QueryCtx | MutationCtx;

const isRole = (r: string | undefined): r is RoleKey => !!r && (ROLE_KEYS as readonly string[]).includes(r);
const personName = (u: Doc<"users">) => u.name ?? u.email ?? "Staff member";

/** Why the editor can't change this person's access, or null if they can. */
function blockReason(editor: Doc<"users">, target: Doc<"users">): string | null {
  if (editor.role !== "admin" && !isCorporate(editor)) return "Only administrators can change someone's access";
  if (editor._id === target._id) return "You can't change your own access";
  if (!isRole(target.role)) return "Give this person a role first";
  if (!canEditRole(editor.role, target.role)) {
    return target.role === "corporate" ? "Corporate always keeps full access" : "Only corporate can change an administrator's access";
  }
  if (!isCorporate(editor) && !canAccessLocation(editor, target.locationId)) return "This person works at another community";
  return null;
}

async function loadTarget(ctx: Ctx, userId: string) {
  const id = ctx.db.normalizeId("users", userId);
  return id ? ctx.db.get("users", id) : null;
}

/** The role's level for every area at the person's community (no personal changes). */
async function roleLevels(ctx: Ctx, role: RoleKey, locationId: Id<"locations"> | undefined) {
  const read = (loc: Id<"locations"> | undefined) =>
    ctx.db
      .query("role_permissions")
      .withIndex("by_location_and_role_and_area", (q) => q.eq("locationId", loc).eq("role", role))
      .take(AREAS.length + 10);
  const [company, community] = await Promise.all([read(undefined), locationId ? read(locationId) : Promise.resolve([])]);
  const saved = new Map(company.map((r) => [r.area, r.level]));
  for (const r of community) saved.set(r.area, r.level);
  return new Map(
    AREAS.map((a) => {
      const own = saved.get(a.key);
      return [a.key as AreaKey, own ? clampLevel(a.key, own) : defaultLevel(role, a.key)];
    }),
  );
}

/** One person's access, area by area: what the role gives, any personal change, and the result. */
export const forUser = query({
  args: { userId: v.string() },
  handler: async (ctx, args) => {
    const editor = await getCurrentUser(ctx);
    if (!editor || (editor.role !== "admin" && !isCorporate(editor))) return null;
    const target = await loadTarget(ctx, args.userId);
    if (!target || !canAccessLocation(editor, target.locationId)) return null;
    if (!isRole(target.role)) return { name: personName(target), blocked: "Give this person a role first", areas: [] };

    const [roleMap, personal] = await Promise.all([roleLevels(ctx, target.role, target.locationId), personalRows(ctx, target._id)]);
    const now = new Date().toISOString();
    const overrides = new Map(personal.map((p) => [p.area, p]));
    const inactive = target.isActive === false;

    return {
      name: personName(target),
      blocked: blockReason(editor, target) ?? (inactive ? "This person no longer works here, so they have no access" : null),
      areas: AREAS.map((a) => {
        const roleLevel = roleMap.get(a.key) ?? a.base;
        const o = overrides.get(a.key);
        const active = !!o && isOverrideActive(o.expiresAt, now);
        const personalLevel = o ? clampLevel(a.key, o.level) : null;
        return {
          key: a.key,
          label: a.label,
          group: a.group,
          choices: choicesFor(a.key),
          roleLevel,
          level: inactive ? ("none" as Level) : active && personalLevel ? personalLevel : roleLevel,
          override: o
            ? { level: personalLevel ?? o.level, expiresAt: o.expiresAt ?? null, reason: o.reason ?? null, active, updatedByName: o.updatedByName, updatedAt: o.updatedAt }
            : null,
        };
      }),
    };
  },
});

/** How many active personal changes each person has, for badges in the staff directory. */
export const counts = query({
  args: {},
  handler: async (ctx): Promise<Record<string, number>> => {
    const editor = await getCurrentUser(ctx);
    if (!editor || (editor.role !== "admin" && !isCorporate(editor))) return {};
    const rows = isCorporate(editor)
      ? await ctx.db.query("staff_permissions").take(1000)
      : editor.locationId
        ? await ctx.db.query("staff_permissions").withIndex("by_location", (q) => q.eq("locationId", editor.locationId)).take(1000)
        : [];
    const now = new Date().toISOString();
    const out: Record<string, number> = {};
    for (const r of rows) if (isOverrideActive(r.expiresAt, now)) out[r.userId] = (out[r.userId] ?? 0) + 1;
    return out;
  },
});

async function requireEditable(ctx: MutationCtx, userId: Id<"users">) {
  const editor = await getCurrentUser(ctx);
  if (!editor) return fail("UNAUTHENTICATED", "Please sign in");
  const target = await ctx.db.get("users", userId);
  if (!target) return fail("NOT_FOUND", "Staff member not found");
  const reason = blockReason(editor, target);
  if (reason) return fail("FORBIDDEN", reason);
  return { editor, target, role: target.role as RoleKey };
}

async function existing(ctx: MutationCtx, userId: Id<"users">, area: AreaKey) {
  return ctx.db
    .query("staff_permissions")
    .withIndex("by_user_and_area", (q) => q.eq("userId", userId).eq("area", area))
    .first();
}

/** Give or remove access in one area for one person, optionally until a set time. */
export const grant = mutation({
  args: {
    userId: v.id("users"),
    area: areaValidator,
    level: levelValidator,
    expiresAt: v.optional(v.string()),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { editor, target, role } = await requireEditable(ctx, args.userId);
    const area = args.area as AreaKey;
    const def = areaDef(area);
    if (!choicesFor(area).includes(args.level)) fail("BAD_REQUEST", `${def.label} can't be set to ${LEVEL_LABELS[args.level]}`);

    const now = new Date();
    let expiresAt: string | undefined;
    if (args.expiresAt) {
      const t = new Date(args.expiresAt);
      if (Number.isNaN(t.getTime())) fail("BAD_REQUEST", "That end date isn't valid");
      if (t <= now) fail("BAD_REQUEST", "The end date must be in the future");
      expiresAt = t.toISOString();
    }
    const reason = args.reason?.trim() || undefined;
    if (reason && reason.length > REASON_MAX) fail("BAD_REQUEST", `Keep the reason under ${REASON_MAX} characters`);

    const roleLevel = (await roleLevels(ctx, role, target.locationId)).get(area) ?? def.base;
    if (args.level === roleLevel && !expiresAt) fail("BAD_REQUEST", `${LEVEL_LABELS[args.level]} is what their role already gives. Remove the personal change instead.`);

    const fields = {
      level: args.level,
      expiresAt,
      reason,
      locationId: target.locationId,
      updatedAt: now.toISOString(),
      updatedByName: editor.name ?? editor.email ?? "Admin",
    };
    const prior = await existing(ctx, target._id, area);
    if (prior) await ctx.db.patch("staff_permissions", prior._id, fields);
    else await ctx.db.insert("staff_permissions", { userId: target._id, area: args.area, ...fields });

    const until = expiresAt ? ` until ${expiresAt.slice(0, 10)}` : "";
    await logAction(ctx, {
      action: "update",
      resourceType: "staff_permission",
      resourceId: `${target._id}:${area}`,
      resourceLabel: `${personName(target)} · ${def.label}`,
      before: { level: prior?.level ?? roleLevel },
      after: { level: args.level, expiresAt: expiresAt ?? null },
      description: `${personName(target)} can now ${LEVEL_LABELS[args.level].toLowerCase()} ${def.label}${until} (role gives ${LEVEL_LABELS[roleLevel].toLowerCase()})${reason ? `: ${reason}` : ""}`,
    });
    return null;
  },
});

/** Drop a personal change so the person goes back to what their role gives. */
export const remove = mutation({
  args: { userId: v.id("users"), area: areaValidator },
  handler: async (ctx, args) => {
    const { target } = await requireEditable(ctx, args.userId);
    const area = args.area as AreaKey;
    const prior = await existing(ctx, target._id, area);
    if (!prior) return null;
    await ctx.db.delete("staff_permissions", prior._id);
    await logAction(ctx, {
      action: "delete",
      resourceType: "staff_permission",
      resourceId: `${target._id}:${area}`,
      resourceLabel: `${personName(target)} · ${areaDef(area).label}`,
      before: { level: prior.level, expiresAt: prior.expiresAt ?? null },
      after: { level: "role default" },
      description: `Removed ${personName(target)}'s personal access to ${areaDef(area).label}; their role's access applies again`,
    });
    return null;
  },
});
