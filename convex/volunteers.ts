import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { logAction } from "./auditLog.ts";
import { canAccessLocation } from "./locationScope.ts";
import { isFeatureOn, requireFeature } from "./featureGuard.ts";
import { fail } from "./maintenanceAccess.ts";
import { requireScope, staffScope } from "./frontDeskAccess.ts";
import { can } from "./permissionGuard.ts";
import {
  INTEREST_LABELS, MAX_PER_EMAIL_PER_DAY, MAX_SIGNUPS_PER_COMMUNITY_PER_HOUR, checkIsCurrent, checkState,
  hoursText, validateCheck, validateHours, validateProfile, validateSignup, type Interest,
} from "./volunteersLogic.ts";

/** Who runs the volunteer program: profiles, checks, status. Any staff member can log hours. */
const canManage = (ctx: QueryCtx | MutationCtx, u: Doc<"users">) => can(ctx, u, "volunteers", "manage");
const MAX_LIST = 500;
const HOUR = 3_600_000;

const statusV = v.union(v.literal("applied"), v.literal("active"), v.literal("inactive"));
const checkV = v.union(v.literal("not_started"), v.literal("pending"), v.literal("cleared"), v.literal("failed"));
const profileArgs = {
  name: v.string(),
  email: v.optional(v.string()),
  phone: v.optional(v.string()),
  interests: v.array(v.string()),
  availability: v.optional(v.string()),
  notes: v.optional(v.string()),
  emergencyContact: v.optional(v.string()),
};

type ProfileArgs = { name: string; email?: string; phone?: string; interests: string[]; availability?: string; notes?: string; emergencyContact?: string };

/** Trimmed fields ready to store; blanks become undefined so patches clear them. */
const cleanProfile = (p: ProfileArgs) => ({
  name: p.name.trim(),
  email: p.email?.trim().toLowerCase() || undefined,
  phone: p.phone?.trim() || undefined,
  interests: [...new Set(p.interests)],
  availability: p.availability?.trim() || undefined,
  notes: p.notes?.trim() || undefined,
  emergencyContact: p.emergencyContact?.trim() || undefined,
});

async function loadVolunteer(ctx: QueryCtx | MutationCtx, user: Doc<"users">, id: Id<"volunteers">) {
  const vol = await ctx.db.get("volunteers", id);
  if (!vol) return fail("NOT_FOUND", "Volunteer not found");
  if (!canAccessLocation(user, vol.locationId)) return fail("FORBIDDEN", "You don't have access to this community");
  await requireFeature(ctx, vol.locationId, "volunteers");
  return vol;
}

async function requireManager(ctx: MutationCtx, id: Id<"volunteers">) {
  const { user } = await requireScope(ctx);
  if (!(await canManage(ctx, user))) fail("FORBIDDEN", "Only activities, front desk or administrators can manage volunteers");
  return { user, vol: await loadVolunteer(ctx, user, id) };
}

const actor = (u: Doc<"users">) => u.name ?? u.email ?? "Staff";

// ── Staff queries ────────────────────────────────────────────────────────────

export const list = query({
  args: { locationId: v.optional(v.id("locations")), today: v.string(), monthStart: v.string() },
  handler: async (ctx, args) => {
    const scope = await staffScope(ctx, args.locationId);
    if (!scope) return null;
    const { user, locationId } = scope;
    if (!(await isFeatureOn(ctx, locationId, "volunteers"))) return null;
    const byStatus = (s: Doc<"volunteers">["status"]) =>
      ctx.db.query("volunteers").withIndex("by_location_and_status", (q) => q.eq("locationId", locationId).eq("status", s)).take(MAX_LIST);
    const [applied, active, inactive, monthHours, loc] = await Promise.all([
      byStatus("applied"), byStatus("active"), byStatus("inactive"),
      ctx.db.query("volunteer_hours").withIndex("by_location_and_day", (q) => q.eq("locationId", locationId).gte("day", args.monthStart).lte("day", args.today)).take(2000),
      ctx.db.get("locations", locationId),
    ]);
    const row = (vol: Doc<"volunteers">) => ({
      _id: vol._id,
      name: vol.name,
      email: vol.email ?? null,
      phone: vol.phone ?? null,
      interests: vol.interests,
      status: vol.status,
      source: vol.source,
      check: checkState(vol.checkStatus, vol.checkExpiresOn, args.today),
      checkExpiresOn: vol.checkExpiresOn ?? null,
      totalMinutes: vol.totalMinutes,
      lastVisitOn: vol.lastVisitOn ?? null,
      createdAt: vol.createdAt,
    });
    const rows = [...applied, ...active, ...inactive].map(row).sort((a, b) => a.name.localeCompare(b.name));
    return {
      locationId,
      locationSlug: loc?.slug ?? null,
      canManage: await canManage(ctx, user),
      rows,
      monthMinutes: monthHours.reduce((n, h) => n + h.minutes, 0),
      // Active volunteers who shouldn't be with residents until their check is redone
      needsCheck: rows.filter((r) => r.status === "active" && !checkIsCurrent(r.check)).length,
    };
  },
});

export const detail = query({
  args: { id: v.string(), today: v.string() },
  handler: async (ctx, args) => {
    const scope = await staffScope(ctx);
    if (!scope) return null;
    const id = ctx.db.normalizeId("volunteers", args.id);
    if (!id) return null;
    const vol = await ctx.db.get("volunteers", id);
    if (!vol || !canAccessLocation(scope.user, vol.locationId)) return null;
    if (!(await isFeatureOn(ctx, vol.locationId, "volunteers"))) return null;
    const hours = await ctx.db.query("volunteer_hours").withIndex("by_volunteer_and_day", (q) => q.eq("volunteerId", id)).order("desc").take(100);
    return {
      volunteer: { ...vol, check: checkState(vol.checkStatus, vol.checkExpiresOn, args.today) },
      hours,
      canManage: await canManage(ctx, scope.user),
    };
  },
});

// ── Staff mutations ──────────────────────────────────────────────────────────

export const create = mutation({
  args: { locationId: v.id("locations"), ...profileArgs },
  handler: async (ctx, { locationId: requested, ...p }) => {
    const { user, locationId } = await requireScope(ctx, requested);
    await requireFeature(ctx, locationId, "volunteers");
    if (!(await canManage(ctx, user))) fail("FORBIDDEN", "Only activities, front desk or administrators can add volunteers");
    const problem = validateProfile(p);
    if (problem) fail("BAD_REQUEST", problem);
    const fields = cleanProfile(p);
    const id = await ctx.db.insert("volunteers", {
      locationId, ...fields, status: "applied", source: "staff", checkStatus: "not_started",
      totalMinutes: 0, createdAt: new Date().toISOString(), createdByName: actor(user),
    });
    await logAction(ctx, { action: "volunteer.create", resourceType: "volunteer", resourceId: id, resourceLabel: fields.name, description: `Added volunteer ${fields.name}` });
    return id;
  },
});

export const update = mutation({
  args: { id: v.id("volunteers"), ...profileArgs },
  handler: async (ctx, { id, ...p }) => {
    const { vol } = await requireManager(ctx, id);
    const problem = validateProfile(p);
    if (problem) fail("BAD_REQUEST", problem);
    const fields = cleanProfile(p);
    await ctx.db.patch("volunteers", id, fields);
    await logAction(ctx, { action: "volunteer.update", resourceType: "volunteer", resourceId: id, resourceLabel: fields.name, description: `Updated ${vol.name}'s profile` });
    return null;
  },
});

export const setStatus = mutation({
  args: { id: v.id("volunteers"), status: statusV, today: v.string() },
  handler: async (ctx, args) => {
    const { vol } = await requireManager(ctx, args.id);
    if (vol.status === args.status) return null;
    // Nobody works with residents without a current, cleared background check
    if (args.status === "active" && !checkIsCurrent(checkState(vol.checkStatus, vol.checkExpiresOn, args.today))) {
      fail("BAD_REQUEST", "Record a cleared, current background check before making them active");
    }
    await ctx.db.patch("volunteers", args.id, { status: args.status });
    await logAction(ctx, {
      action: "volunteer.status", resourceType: "volunteer", resourceId: args.id, resourceLabel: vol.name,
      before: { status: vol.status }, after: { status: args.status }, description: `${vol.name} is now ${args.status}`,
    });
    return null;
  },
});

export const updateCheck = mutation({
  args: { id: v.id("volunteers"), status: checkV, clearedOn: v.optional(v.string()), expiresOn: v.optional(v.string()), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { user, vol } = await requireManager(ctx, args.id);
    const problem = validateCheck(args);
    if (problem) fail("BAD_REQUEST", problem);
    const note = args.note?.trim() || undefined;
    if (note && note.length > 300) fail("BAD_REQUEST", "Keep the note under 300 characters");
    const cleared = args.status === "cleared";
    // A check that didn't clear takes them off the active list right away
    const status = args.status === "failed" && vol.status === "active" ? "inactive" : vol.status;
    await ctx.db.patch("volunteers", args.id, {
      checkStatus: args.status,
      checkClearedOn: cleared ? args.clearedOn : undefined,
      checkExpiresOn: cleared ? args.expiresOn : undefined,
      checkNote: note,
      checkUpdatedByName: actor(user),
      status,
    });
    await logAction(ctx, {
      action: "volunteer.check", resourceType: "volunteer", resourceId: args.id, resourceLabel: vol.name,
      before: { checkStatus: vol.checkStatus }, after: { checkStatus: args.status },
      description: `Background check for ${vol.name} set to ${args.status.replace("_", " ")}`,
    });
    return null;
  },
});

/** Recompute the volunteer's totals from their own log (bounded per volunteer). */
async function refreshTotals(ctx: MutationCtx, volunteerId: Id<"volunteers">) {
  const all = await ctx.db.query("volunteer_hours").withIndex("by_volunteer_and_day", (q) => q.eq("volunteerId", volunteerId)).order("desc").take(5000);
  await ctx.db.patch("volunteers", volunteerId, {
    totalMinutes: all.reduce((n, h) => n + h.minutes, 0),
    lastVisitOn: all[0]?.day,
  });
}

export const logHours = mutation({
  args: { id: v.id("volunteers"), day: v.string(), minutes: v.number(), activity: v.optional(v.string()), today: v.string() },
  handler: async (ctx, args) => {
    const { user } = await requireScope(ctx);
    const vol = await loadVolunteer(ctx, user, args.id);
    if (vol.status === "applied") fail("BAD_REQUEST", "Make them an active volunteer before logging hours");
    const problem = validateHours(args, args.today);
    if (problem) fail("BAD_REQUEST", problem);
    const activity = args.activity?.trim() || undefined;
    await ctx.db.insert("volunteer_hours", {
      locationId: vol.locationId, volunteerId: vol._id, day: args.day, minutes: args.minutes, activity,
      loggedAt: new Date().toISOString(), loggedByName: actor(user),
    });
    await ctx.db.patch("volunteers", vol._id, {
      totalMinutes: vol.totalMinutes + args.minutes,
      lastVisitOn: !vol.lastVisitOn || args.day > vol.lastVisitOn ? args.day : vol.lastVisitOn,
    });
    await logAction(ctx, {
      action: "volunteer.hours", resourceType: "volunteer", resourceId: vol._id, resourceLabel: vol.name,
      description: `Logged ${hoursText(args.minutes)} for ${vol.name} on ${args.day}${activity ? ` (${activity})` : ""}`,
    });
    return null;
  },
});

export const removeHours = mutation({
  args: { hoursId: v.id("volunteer_hours") },
  handler: async (ctx, args) => {
    const entry = await ctx.db.get("volunteer_hours", args.hoursId);
    if (!entry) return null;
    const { vol } = await requireManager(ctx, entry.volunteerId);
    await ctx.db.delete("volunteer_hours", entry._id);
    await refreshTotals(ctx, vol._id);
    await logAction(ctx, {
      action: "volunteer.hours_remove", resourceType: "volunteer", resourceId: vol._id, resourceLabel: vol.name,
      description: `Removed ${hoursText(entry.minutes)} logged for ${vol.name} on ${entry.day}`,
    });
    return null;
  },
});

export const remove = mutation({
  args: { id: v.id("volunteers") },
  handler: async (ctx, args) => {
    const { vol } = await requireManager(ctx, args.id);
    // Keep anyone with logged hours so the history stays; they can be made inactive instead
    const any = await ctx.db.query("volunteer_hours").withIndex("by_volunteer_and_day", (q) => q.eq("volunteerId", vol._id)).first();
    if (any) fail("CONFLICT", "This volunteer has logged hours. Mark them inactive instead so their history is kept.");
    await ctx.db.delete("volunteers", vol._id);
    await logAction(ctx, { action: "volunteer.delete", resourceType: "volunteer", resourceId: vol._id, resourceLabel: vol.name, description: `Deleted volunteer ${vol.name}` });
    return null;
  },
});

// ── Public sign-up (no sign-in) ──────────────────────────────────────────────

const NOTIFY_ROLES = new Set(["activities", "admin"]);

export const signup = mutation({
  args: {
    slug: v.string(),
    ...profileArgs,
    // Hidden field real visitors never fill in; bots usually do
    website: v.optional(v.string()),
  },
  handler: async (ctx, { slug, website, ...p }) => {
    const loc = await ctx.db.query("locations").withIndex("by_slug", (q) => q.eq("slug", slug)).unique();
    if (!loc || loc.isActive === false) return fail("NOT_FOUND", "We couldn't find that community");
    await requireFeature(ctx, loc._id, "volunteers");
    const problem = validateSignup(p);
    if (problem) return fail("BAD_REQUEST", problem);
    if (website?.trim()) return null;

    const fields = cleanProfile(p);
    const email = fields.email!;
    const nowMs = Date.now();
    const hourAgo = new Date(nowMs - HOUR).toISOString();
    const recent = await ctx.db.query("volunteers")
      .withIndex("by_location_and_createdAt", (q) => q.eq("locationId", loc._id).gte("createdAt", hourAgo)).take(MAX_SIGNUPS_PER_COMMUNITY_PER_HOUR);
    if (recent.length >= MAX_SIGNUPS_PER_COMMUNITY_PER_HOUR) return fail("BAD_REQUEST", "We're getting a lot of sign-ups right now. Please try again in a little while.");

    // The same person signing up twice updates their application instead of making a duplicate
    const existing = await ctx.db.query("volunteers").withIndex("by_location_and_email", (q) => q.eq("locationId", loc._id).eq("email", email)).take(MAX_PER_EMAIL_PER_DAY + 1);
    const dayAgo = new Date(nowMs - 24 * HOUR).toISOString();
    if (existing.filter((e) => e.createdAt >= dayAgo).length >= MAX_PER_EMAIL_PER_DAY) return fail("BAD_REQUEST", "We already have your sign-up. We'll be in touch soon.");
    const open = existing.find((e) => e.status !== "inactive");
    if (open) {
      if (open.status === "applied") await ctx.db.patch("volunteers", open._id, { ...fields, email });
      return null;
    }

    const id = await ctx.db.insert("volunteers", {
      locationId: loc._id, ...fields, email, status: "applied", source: "website", checkStatus: "not_started",
      totalMinutes: 0, createdAt: new Date(nowMs).toISOString(),
    });
    const interests = fields.interests.map((i) => INTEREST_LABELS[i as Interest]).join(", ");
    const staff = await ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", loc._id)).take(200);
    for (const u of staff) {
      if (!u.role || !NOTIFY_ROLES.has(u.role) || u.isActive === false) continue;
      await ctx.db.insert("notifications", {
        userId: u._id,
        type: "volunteer_signup",
        title: `New volunteer sign-up: ${fields.name}`,
        body: interests ? `Interested in ${interests}. Open Volunteers to follow up.` : "Open Volunteers to follow up.",
      });
    }
    await logAction(ctx, { action: "volunteer.signup", resourceType: "volunteer", resourceId: id, resourceLabel: fields.name, description: `Website volunteer sign-up from ${fields.name}` });
    return null;
  },
});
