import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, getCurrentUser, isCorporate, resolveLocation } from "./locationScope.ts";
import { can } from "./permissionGuard.ts";
import { fail } from "./maintenanceAccess.ts";
import { logAction } from "./auditLog.ts";
import { roleValidator, type RoleKey } from "./permissionsLogic.ts";
import { appliesTo, checkPolicy, kindValidator } from "./policyLogic.ts";

const MANAGE_MESSAGE = "Only administrators can publish policies";
const PER_SCOPE = 300;
const clip = (s: string | undefined, max = 200) => (s?.trim() ? s.trim().slice(0, max) : undefined);

/** Company-wide policies plus the community's own. */
async function policiesFor(ctx: QueryCtx, locationId: Id<"locations">, archived: boolean) {
  const [company, local] = await Promise.all([
    ctx.db.query("policies").withIndex("by_location_and_archived", (q) => q.eq("locationId", undefined).eq("archived", archived)).take(PER_SCOPE),
    ctx.db.query("policies").withIndex("by_location_and_archived", (q) => q.eq("locationId", locationId).eq("archived", archived)).take(PER_SCOPE),
  ]);
  return [...company, ...local];
}

/** Active staff at a community whom a policy asks to acknowledge. */
const audienceOf = (p: Doc<"policies">, staff: Doc<"users">[]) => staff.filter((u) => appliesTo(p.audience, u.role));

async function activeStaff(ctx: QueryCtx, locationId: Id<"locations">) {
  return (await ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(500)).filter((u) => u.isActive !== false);
}

async function ackedIds(ctx: QueryCtx, p: Doc<"policies">) {
  const acks = await ctx.db.query("policy_acks").withIndex("by_policy_and_version", (q) => q.eq("policyId", p._id).eq("version", p.version)).take(1000);
  return new Map(acks.map((a) => [a.userId, a.acknowledgedAt]));
}

/** Can this person see this policy (scope) and is it meant for them (audience)? */
const visible = (user: Doc<"users">, p: Doc<"policies">) => !p.locationId || canAccessLocation(user, p.locationId);

export const list = query({
  args: { locationId: v.optional(v.id("locations")), archived: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId || !(await can(ctx, user, "policies", "view"))) return null;
    const canManage = await can(ctx, user, "policies", "manage");
    const policies = await policiesFor(ctx, locationId, !!args.archived && canManage);
    const staff = canManage ? await activeStaff(ctx, locationId) : [];
    const rows = await Promise.all(policies.map(async (p) => {
      const mine = await ctx.db.query("policy_acks").withIndex("by_user_and_policy", (q) => q.eq("userId", user._id).eq("policyId", p._id)).take(50);
      const forMe = p.requiresAck && appliesTo(p.audience, user.role);
      let progress: { done: number; total: number } | null = null;
      if (canManage && p.requiresAck) {
        const acked = await ackedIds(ctx, p);
        const people = audienceOf(p, staff);
        progress = { done: people.filter((u) => acked.has(u._id)).length, total: people.length };
      }
      return {
        _id: p._id, kind: p.kind, category: p.category, number: p.number ?? null, title: p.title, version: p.version,
        effectiveDate: p.effectiveDate, requiresAck: p.requiresAck, audience: p.audience ?? [], companyWide: !p.locationId,
        updatedAt: p.updatedAt, hasFile: !!p.storageId,
        needsMyAck: forMe && !mine.some((a) => a.version === p.version), progress,
      };
    }));
    rows.sort((a, b) => a.category.localeCompare(b.category) || (a.number ?? "").localeCompare(b.number ?? "") || a.title.localeCompare(b.title));
    return { locationId, canManage, isCorporate: isCorporate(user), policies: rows, pendingForMe: rows.filter((r) => r.needsMyAck).length };
  },
});

/** How many policies are waiting for the signed-in person, for the dashboard reminder. */
export const myPending = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return 0;
    const locationId = await resolveLocation(ctx, user, undefined);
    if (!locationId || !(await can(ctx, user, "policies", "view"))) return 0;
    const policies = (await policiesFor(ctx, locationId, false)).filter((p) => p.requiresAck && appliesTo(p.audience, user.role));
    const acks = await Promise.all(policies.map((p) =>
      ctx.db.query("policy_acks").withIndex("by_user_and_policy", (q) => q.eq("userId", user._id).eq("policyId", p._id)).take(50)));
    return policies.filter((p, i) => !acks[i].some((a) => a.version === p.version)).length;
  },
});

export const get = query({
  args: { id: v.string(), locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const id = ctx.db.normalizeId("policies", args.id);
    const p = id ? await ctx.db.get("policies", id) : null;
    if (!p || !visible(user, p) || !(await can(ctx, user, "policies", "view"))) return null;
    const canManage = await can(ctx, user, "policies", "manage");
    if (p.archived && !canManage) return null;
    const [fileUrl, acked, mine] = await Promise.all([
      p.storageId ? ctx.storage.getUrl(p.storageId) : null,
      ackedIds(ctx, p),
      ctx.db.query("policy_acks").withIndex("by_user_and_policy", (q) => q.eq("userId", user._id).eq("policyId", p._id)).take(50),
    ]);
    let roster: { userId: Id<"users">; name: string; role: RoleKey | null; acknowledgedAt: string | null }[] = [];
    if (canManage && p.requiresAck) {
      const locationId = p.locationId ?? (await resolveLocation(ctx, user, args.locationId));
      if (locationId) {
        roster = audienceOf(p, await activeStaff(ctx, locationId))
          .map((u) => ({ userId: u._id, name: u.name ?? "Staff", role: u.role ?? null, acknowledgedAt: acked.get(u._id) ?? null }))
          .sort((a, b) => Number(!!a.acknowledgedAt) - Number(!!b.acknowledgedAt) || a.name.localeCompare(b.name));
      }
    }
    const myAck = mine.find((a) => a.version === p.version);
    return {
      _id: p._id, kind: p.kind, category: p.category, number: p.number ?? null, title: p.title, body: p.body,
      fileUrl, fileName: p.fileName ?? null, version: p.version, effectiveDate: p.effectiveDate, requiresAck: p.requiresAck,
      audience: p.audience ?? [], companyWide: !p.locationId, archived: p.archived, changeNote: p.changeNote ?? null,
      updatedAt: p.updatedAt, updatedByName: p.updatedByName, canManage,
      forMe: p.requiresAck && appliesTo(p.audience, user.role), myAckAt: myAck?.acknowledgedAt ?? null, roster,
    };
  },
});

async function manager(ctx: MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Please sign in");
  if (!(await can(ctx, user, "policies", "manage"))) return fail("FORBIDDEN", MANAGE_MESSAGE);
  return user;
}

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await manager(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

const fields = {
  kind: kindValidator,
  category: v.string(),
  number: v.optional(v.string()),
  title: v.string(),
  body: v.string(),
  storageId: v.optional(v.id("_storage")),
  fileName: v.optional(v.string()),
  effectiveDate: v.string(),
  requiresAck: v.boolean(),
  audience: v.array(roleValidator),
};

export const create = mutation({
  args: { ...fields, locationId: v.optional(v.id("locations")), companyWide: v.boolean() },
  handler: async (ctx, args) => {
    const user = await manager(ctx);
    // Only corporate can publish to every community at once
    if (args.companyWide && !isCorporate(user)) fail("FORBIDDEN", "Only corporate can publish company-wide policies");
    const locationId = args.companyWide ? undefined : await resolveLocation(ctx, user, args.locationId);
    if (!args.companyWide && !locationId) fail("FORBIDDEN", "Pick a community you have access to");
    const problem = checkPolicy({ ...args, hasFile: !!args.storageId });
    if (problem) fail("BAD_REQUEST", problem);
    const id = await ctx.db.insert("policies", {
      locationId: locationId ?? undefined, kind: args.kind, category: clip(args.category, 60) ?? "Other", number: clip(args.number, 30),
      title: clip(args.title)!, body: args.body.trim(), storageId: args.storageId, fileName: clip(args.fileName),
      version: 1, effectiveDate: args.effectiveDate, requiresAck: args.requiresAck, audience: args.audience,
      archived: false, updatedAt: new Date().toISOString(), updatedByName: user.name ?? "Administrator",
    });
    await logAction(ctx, { action: "create", resourceType: "policy", resourceId: id, resourceLabel: args.title, description: `Published policy "${args.title}"` });
    return id;
  },
});

async function editable(ctx: MutationCtx, id: Id<"policies">) {
  const user = await manager(ctx);
  const p = await ctx.db.get("policies", id);
  if (!p || !visible(user, p)) return fail("NOT_FOUND", "Policy not found");
  if (!p.locationId && !isCorporate(user)) return fail("FORBIDDEN", "Only corporate can change company-wide policies");
  return { user, p };
}

/** Saves changes. A new version asks everyone in the audience to acknowledge again. */
export const update = mutation({
  args: { id: v.id("policies"), ...fields, keepFile: v.optional(v.boolean()), newVersion: v.boolean(), changeNote: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { user, p } = await editable(ctx, args.id);
    const storageId = args.keepFile ? p.storageId : args.storageId;
    const fileName = args.keepFile ? p.fileName : clip(args.fileName);
    const problem = checkPolicy({ ...args, hasFile: !!storageId });
    if (problem) fail("BAD_REQUEST", problem);
    const changeNote = clip(args.changeNote, 300);
    if (args.newVersion && !changeNote) fail("BAD_REQUEST", "Say what changed in this version");
    const version = args.newVersion ? p.version + 1 : p.version;
    await ctx.db.patch("policies", p._id, {
      kind: args.kind, category: clip(args.category, 60) ?? "Other", number: clip(args.number, 30), title: clip(args.title)!,
      body: args.body.trim(), storageId, fileName, effectiveDate: args.effectiveDate,
      requiresAck: args.requiresAck, audience: args.audience, version, changeNote: args.newVersion ? changeNote : p.changeNote,
      updatedAt: new Date().toISOString(), updatedByName: user.name ?? "Administrator",
    });
    await logAction(ctx, {
      action: "update", resourceType: "policy", resourceId: p._id, resourceLabel: args.title,
      description: args.newVersion ? `Published version ${version} of "${args.title}": ${changeNote}` : `Edited "${args.title}"`,
    });
    return version;
  },
});

export const setArchived = mutation({
  args: { id: v.id("policies"), archived: v.boolean() },
  handler: async (ctx, args) => {
    const { p } = await editable(ctx, args.id);
    await ctx.db.patch("policies", p._id, { archived: args.archived });
    await logAction(ctx, { action: "update", resourceType: "policy", resourceId: p._id, resourceLabel: p.title, description: `${args.archived ? "Retired" : "Restored"} "${p.title}"` });
    return null;
  },
});

export const acknowledge = mutation({
  args: { id: v.id("policies"), version: v.number() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return fail("UNAUTHENTICATED", "Please sign in");
    const p = await ctx.db.get("policies", args.id);
    if (!p || p.archived || !visible(user, p)) return fail("NOT_FOUND", "Policy not found");
    if (!p.requiresAck || !appliesTo(p.audience, user.role)) return fail("BAD_REQUEST", "This policy doesn't need your acknowledgment");
    // The person must acknowledge the version they read, not one published while they were reading
    if (args.version !== p.version) return fail("CONFLICT", "A newer version was just published. Please read it first");
    const mine = await ctx.db.query("policy_acks").withIndex("by_user_and_policy", (q) => q.eq("userId", user._id).eq("policyId", p._id)).take(50);
    if (mine.some((a) => a.version === p.version)) return null;
    await ctx.db.insert("policy_acks", {
      policyId: p._id, version: p.version, userId: user._id, userName: user.name ?? "Staff", acknowledgedAt: new Date().toISOString(),
    });
    return null;
  },
});
