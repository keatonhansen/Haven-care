import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, getCurrentUser, resolveLocation } from "./locationScope.ts";
import { can } from "./permissionGuard.ts";
import { fail } from "./maintenanceAccess.ts";
import { logAction } from "./auditLog.ts";
import { checkDesignation, overlaps, stateOf } from "./actingAdminLogic.ts";

const clip = (s: string | undefined, max = 300) => (s?.trim() ? s.trim().slice(0, max) : undefined);

async function scope(ctx: QueryCtx | MutationCtx, requested: Id<"locations"> | undefined) {
  const user = await getCurrentUser(ctx);
  if (!user) return null;
  return { user, locationId: await resolveLocation(ctx, user, requested) };
}

/** Designations that haven't ended yet, plus the 20 most recent past ones. */
async function forLocation(ctx: QueryCtx | MutationCtx, locationId: Id<"locations">, today: string) {
  const [current, past] = await Promise.all([
    ctx.db.query("acting_administrators").withIndex("by_location_and_end", (q) => q.eq("locationId", locationId).gte("endDate", today)).take(50),
    ctx.db.query("acting_administrators").withIndex("by_location_and_end", (q) => q.eq("locationId", locationId).lt("endDate", today)).order("desc").take(20),
  ]);
  return { current, past };
}

const shape = (d: Doc<"acting_administrators">, today: string) => ({
  _id: d._id, actingName: d.actingName, actingTitle: d.actingTitle ?? null, actingPhone: d.actingPhone ?? null,
  absentName: d.absentName, startDate: d.startDate, endDate: d.endDate, reason: d.reason ?? null,
  designatedByName: d.designatedByName, designatedAt: d.designatedAt, revokedByName: d.revokedByName ?? null,
  state: stateOf(d, today),
});

/** Who is in charge today at a community, for the dashboard banner and the Leadership page. */
export const overview = query({
  args: { locationId: v.optional(v.id("locations")), today: v.string() },
  handler: async (ctx, args) => {
    const s = await scope(ctx, args.locationId);
    if (!s || !s.locationId) return null;
    if (!(await can(ctx, s.user, "leadership", "view"))) return null;
    const [{ current, past }, location, canManage] = await Promise.all([
      forLocation(ctx, s.locationId, args.today),
      ctx.db.get("locations", s.locationId),
      can(ctx, s.user, "leadership", "manage"),
    ]);
    const live = current.filter((d) => !d.revokedAt).sort((a, b) => a.startDate.localeCompare(b.startDate));
    const active = live.find((d) => d.startDate <= args.today) ?? null;
    return {
      locationId: s.locationId, locationName: location?.name ?? "", canManage,
      active: active ? shape(active, args.today) : null,
      upcoming: live.filter((d) => d.startDate > args.today).map((d) => shape(d, args.today)),
      // Revoked future designations go with the history
      history: [...current.filter((d) => d.revokedAt), ...past].map((d) => shape(d, args.today)),
      // People who can be designated: active staff at this community
      candidates: canManage
        ? (await ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", s.locationId!)).take(300))
            .filter((u) => u.isActive !== false && !!u.name)
            .map((u) => ({ _id: u._id, name: u.name!, title: u.title ?? null, phone: u.phone ?? null }))
            .sort((a, b) => a.name.localeCompare(b.name))
        : [],
    };
  },
});

export const designate = mutation({
  args: {
    locationId: v.optional(v.id("locations")),
    actingUserId: v.id("users"),
    absentName: v.string(),
    startDate: v.string(),
    endDate: v.string(),
    today: v.string(),
    reason: v.optional(v.string()),
    actingPhone: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const s = await scope(ctx, args.locationId);
    if (!s) return fail("UNAUTHENTICATED", "Please sign in");
    if (!(await can(ctx, s.user, "leadership", "manage"))) return fail("FORBIDDEN", "Only administrators can designate an acting administrator");
    if (!s.locationId) return fail("FORBIDDEN", "Pick a community you have access to");
    const locationId = s.locationId;
    const problem = checkDesignation(args, args.today);
    if (problem) fail("BAD_REQUEST", problem);
    const absentName = clip(args.absentName, 120);
    if (!absentName) fail("BAD_REQUEST", "Name the administrator who will be away");
    const acting = await ctx.db.get("users", args.actingUserId);
    if (!acting || acting.locationId !== locationId || acting.isActive === false) fail("BAD_REQUEST", "Pick an active staff member at this community");
    if (acting!.name?.trim().toLowerCase() === absentName!.toLowerCase()) fail("BAD_REQUEST", "The acting administrator can't be the person who is away");

    const { current } = await forLocation(ctx, locationId, args.today);
    const clash = current.find((d) => overlaps(d, args));
    if (clash) fail("CONFLICT", `${clash.actingName} is already designated for part of those dates`);

    const actingName = acting!.name ?? "Staff";
    const id = await ctx.db.insert("acting_administrators", {
      locationId, actingUserId: acting!._id, actingName, actingTitle: acting!.title,
      actingPhone: clip(args.actingPhone, 40) ?? acting!.phone, absentName: absentName!,
      startDate: args.startDate, endDate: args.endDate, reason: clip(args.reason),
      designatedById: s.user._id, designatedByName: s.user.name ?? "Administrator", designatedAt: new Date().toISOString(),
    });
    if (acting!._id !== s.user._id) {
      await ctx.db.insert("notifications", {
        userId: acting!._id, type: "acting_admin", title: "You're the acting administrator",
        body: `${s.user.name ?? "An administrator"} designated you to be in charge from ${args.startDate} to ${args.endDate} while ${absentName} is away.`,
        createdBy: s.user._id,
      });
    }
    await logAction(ctx, {
      action: "create", resourceType: "acting_administrator", resourceId: id, resourceLabel: actingName,
      description: `Designated ${actingName} acting administrator ${args.startDate} to ${args.endDate} (${absentName} away)`,
    });
    return id;
  },
});

export const revoke = mutation({
  args: { id: v.id("acting_administrators") },
  handler: async (ctx, args) => {
    const s = await scope(ctx, undefined);
    if (!s) return fail("UNAUTHENTICATED", "Please sign in");
    const d = await ctx.db.get("acting_administrators", args.id);
    if (!d || !canAccessLocation(s.user, d.locationId)) return fail("NOT_FOUND", "Designation not found");
    if (!(await can(ctx, s.user, "leadership", "manage"))) return fail("FORBIDDEN", "Only administrators can end a designation");
    if (d.revokedAt) return null;
    await ctx.db.patch("acting_administrators", d._id, { revokedAt: new Date().toISOString(), revokedByName: s.user.name ?? "Administrator" });
    await logAction(ctx, {
      action: "update", resourceType: "acting_administrator", resourceId: d._id, resourceLabel: d.actingName,
      description: `Ended ${d.actingName}'s acting administrator designation`,
    });
    return null;
  },
});
