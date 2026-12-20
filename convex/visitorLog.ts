import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { opsMutation as mutation, opsQuery as query, publicMutation, publicQuery } from "./residentServer";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { logAction } from "./auditLog.ts";
import { fail } from "./maintenanceAccess.ts";
import { requireScope, staffScope } from "./frontDeskAccess.ts";
import { can } from "./permissionGuard.ts";
import { isFeatureOn, requireFeature } from "./featureGuard.ts";
import { MAX_IN_BUILDING, REASON_LABELS, nameKey, publicName, validateSignIn } from "./visitorLogLogic.ts";

const MAX_RESIDENTS = 1000;
const MAX_SEARCH = 50;
const FEATURE = "visitors";

const reasonValidator = v.union(
  v.literal("family"), v.literal("friend"), v.literal("healthcare"), v.literal("vendor"),
  v.literal("tour"), v.literal("volunteer"), v.literal("other"),
);

const inBuilding = (ctx: QueryCtx, locationId: Id<"locations">) =>
  ctx.db.query("visitor_logs")
    .withIndex("by_location_and_status", (q) => q.eq("locationId", locationId).eq("status", "in"))
    .take(MAX_IN_BUILDING);

const currentResidents = (ctx: QueryCtx, locationId: Id<"locations">) =>
  ctx.db.query("leads")
    .withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "moved_in"))
    .take(MAX_RESIDENTS);

const fullName = (r: Pick<Doc<"leads">, "firstName" | "lastName">) => `${r.firstName} ${r.lastName}`.trim();
const trimmed = (s: string | undefined) => (s?.trim() ? s.trim() : undefined);

// ─── Queries ─────────────────────────────────────────────────────────────────

/** Everyone signed in right now, oldest first, for the desk and for emergencies. */
export const current = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const scope = await staffScope(ctx, args.locationId);
    if (!scope) return null;
    if (!(await isFeatureOn(ctx, scope.locationId, FEATURE))) return null;
    const [rows, location] = await Promise.all([inBuilding(ctx, scope.locationId), ctx.db.get("locations", scope.locationId)]);
    rows.sort((a, b) => a.signedInAt.localeCompare(b.signedInAt));
    return {
      locationId: scope.locationId,
      locationName: location?.name ?? "",
      visitors: rows,
      canDelete: await can(ctx, scope.user, "front_desk_logs", "manage"),
    };
  },
});

/** The lobby tablet only sees first names and last initials of who's signed in. */
export const kioskBoard = publicQuery({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const scope = await staffScope(ctx, args.locationId);
    if (!scope) return null;
    if (!(await isFeatureOn(ctx, scope.locationId, FEATURE))) return null;
    const [rows, location] = await Promise.all([inBuilding(ctx, scope.locationId), ctx.db.get("locations", scope.locationId)]);
    return {
      locationId: scope.locationId,
      locationName: location?.name ?? "",
      visitors: rows
        .map((r) => ({ _id: r._id, name: publicName(r.visitorName), signedInAt: r.signedInAt }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  },
});

/** Current residents for the desk's "visiting" picker. */
export const residentOptions = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const scope = await staffScope(ctx, args.locationId);
    if (!scope) return [];
    const residents = await currentResidents(ctx, scope.locationId);
    return residents
      .map((r) => ({ _id: r._id, name: fullName(r), unitNumber: r.unitNumber ?? null }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

/** Past visits: one day at a time, all visits for a resident, or a search by visitor name. */
export const history = query({
  args: {
    locationId: v.optional(v.id("locations")),
    filter: v.union(
      v.object({ kind: v.literal("day"), startIso: v.string(), endIso: v.string() }),
      v.object({ kind: v.literal("resident"), leadId: v.id("leads") }),
      v.object({ kind: v.literal("search"), text: v.string() }),
    ),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const empty = { page: [], isDone: true, continueCursor: "" };
    const scope = await staffScope(ctx, args.locationId);
    if (!scope) return empty;
    const { locationId } = scope;
    if (!(await isFeatureOn(ctx, locationId, FEATURE))) return empty;
    const f = args.filter;
    if (f.kind === "day") {
      return await ctx.db.query("visitor_logs")
        .withIndex("by_location_and_signedInAt", (q) => q.eq("locationId", locationId).gte("signedInAt", f.startIso).lt("signedInAt", f.endIso))
        .order("desc")
        .paginate(args.paginationOpts);
    }
    if (f.kind === "resident") {
      const lead = await ctx.db.get("leads", f.leadId);
      if (!lead || lead.locationId !== locationId) return empty;
      return await ctx.db.query("visitor_logs")
        .withIndex("by_lead_and_signedInAt", (q) => q.eq("leadId", f.leadId))
        .order("desc")
        .paginate(args.paginationOpts);
    }
    const text = f.text.trim();
    if (!text) return empty;
    // Search results are ranked, not paged by date, so return one capped page.
    const page = await ctx.db.query("visitor_logs")
      .withSearchIndex("search_visitor", (q) => q.search("visitorName", text).eq("locationId", locationId))
      .take(MAX_SEARCH);
    return { page, isDone: true, continueCursor: "" };
  },
});

// ─── Mutations ───────────────────────────────────────────────────────────────

const signInFields = {
  visitorName: v.string(),
  phone: v.optional(v.string()),
  reason: reasonValidator,
  leadId: v.optional(v.id("leads")),
  visitingName: v.optional(v.string()),
  notes: v.optional(v.string()),
};

/** Match a typed resident name to a current resident, so tablet visits show on that resident's history. */
async function matchResident(ctx: MutationCtx, locationId: Id<"locations">, typed: string) {
  const key = nameKey(typed);
  const residents = await currentResidents(ctx, locationId);
  const hits = residents.filter((r) => nameKey(fullName(r)) === key);
  return hits.length === 1 ? hits[0] : null;
}

export const signIn = publicMutation({
  args: { ...signInFields, locationId: v.optional(v.id("locations")), selfService: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const { user, locationId } = await requireScope(ctx, args.locationId);
    await requireFeature(ctx, locationId, FEATURE);
    const problem = validateSignIn(args);
    if (problem) fail("BAD_REQUEST", problem);
    let lead: Doc<"leads"> | null = null;
    if (args.leadId) {
      lead = await ctx.db.get("leads", args.leadId);
      if (!lead || lead.locationId !== locationId || lead.stage !== "moved_in") fail("BAD_REQUEST", "That resident isn't living at this community");
    } else if (args.visitingName) {
      lead = await matchResident(ctx, locationId, args.visitingName);
    }
    const visitorName = args.visitorName.trim();
    const open = await inBuilding(ctx, locationId);
    if (open.length >= MAX_IN_BUILDING) fail("BAD_REQUEST", "The visitor list is full. Sign out visitors who have left first.");
    if (open.some((r) => nameKey(r.visitorName) === nameKey(visitorName))) {
      fail("CONFLICT", `${publicName(visitorName)} is already signed in. Sign out first.`);
    }
    const visitingName = lead ? fullName(lead) : (args.visitingName ?? "").trim();
    const id = await ctx.db.insert("visitor_logs", {
      locationId,
      visitorName,
      phone: trimmed(args.phone),
      reason: args.reason,
      leadId: lead?._id,
      visitingName,
      notes: trimmed(args.notes),
      status: "in",
      signedInAt: new Date().toISOString(),
      selfService: args.selfService ?? false,
      signedInById: user._id,
      signedInByName: args.selfService ? "Lobby tablet" : user.name ?? "Staff",
    });
    await logAction(ctx, {
      action: "create", resourceType: "visitor_log", resourceId: id, resourceLabel: visitorName,
      description: `Signed in visitor ${visitorName} (${REASON_LABELS[args.reason]}) to see ${visitingName}`,
      leadId: lead?._id,
    });
    return id;
  },
});

export const signOut = publicMutation({
  args: { id: v.id("visitor_logs"), selfService: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const row = await ctx.db.get("visitor_logs", args.id);
    if (!row) return fail("NOT_FOUND", "Visit not found");
    const { user } = await requireScope(ctx, row.locationId);
    await requireFeature(ctx, row.locationId, FEATURE);
    if (row.status === "out") return null; // already signed out on another device
    const by = args.selfService ? "Lobby tablet" : user.name ?? "Staff";
    await ctx.db.patch("visitor_logs", row._id, { status: "out", signedOutAt: new Date().toISOString(), signedOutByName: by });
    await logAction(ctx, {
      action: "update", resourceType: "visitor_log", resourceId: row._id, resourceLabel: row.visitorName,
      description: `Signed out visitor ${row.visitorName}`, leadId: row.leadId,
    });
    return null;
  },
});

/** Clears everyone left signed in from earlier days (forgot to sign out). */
export const signOutBefore = mutation({
  args: { locationId: v.optional(v.id("locations")), beforeIso: v.string() },
  handler: async (ctx, args) => {
    const { user, locationId } = await requireScope(ctx, args.locationId);
    await requireFeature(ctx, locationId, FEATURE);
    if (Number.isNaN(Date.parse(args.beforeIso))) fail("BAD_REQUEST", "Invalid date");
    const stale = (await inBuilding(ctx, locationId)).filter((r) => r.signedInAt < args.beforeIso);
    const now = new Date().toISOString();
    for (const row of stale) {
      await ctx.db.patch("visitor_logs", row._id, {
        status: "out", signedOutAt: now, signedOutByName: user.name ?? "Staff",
        notes: [row.notes, "Signed out later (didn't sign out on the day)"].filter(Boolean).join(" · "),
      });
    }
    if (stale.length > 0) {
      await logAction(ctx, {
        action: "update", resourceType: "visitor_log", resourceId: locationId,
        description: `Signed out ${stale.length} visitor${stale.length === 1 ? "" : "s"} left signed in from earlier days`,
      });
    }
    return stale.length;
  },
});

export const remove = mutation({
  args: { id: v.id("visitor_logs") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get("visitor_logs", args.id);
    if (!row) return fail("NOT_FOUND", "Visit not found");
    const { user } = await requireScope(ctx, row.locationId);
    await requireFeature(ctx, row.locationId, FEATURE);
    if (!(await can(ctx, user, "front_desk_logs", "manage"))) fail("FORBIDDEN", "Only the front desk and administrators can delete visits");
    await ctx.db.delete("visitor_logs", row._id);
    await logAction(ctx, {
      action: "delete", resourceType: "visitor_log", resourceId: row._id, resourceLabel: row.visitorName,
      before: { visitorName: row.visitorName, visitingName: row.visitingName, signedInAt: row.signedInAt },
      description: `Deleted visit by ${row.visitorName}`, leadId: row.leadId,
    });
    return null;
  },
});
