import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, getCurrentUser, isCorporate, defaultLocation } from "./locationScope";
import { logAction } from "./auditLog";
import { grievanceDue, isGrievanceOverdue } from "./qaLogic";
import { can } from "./permissionGuard";

// Front desk often takes the complaint, so they can log one; leadership works it

const categoryValidator = v.union(
  v.literal("care"), v.literal("staff"), v.literal("dining"), v.literal("housekeeping"),
  v.literal("billing"), v.literal("rights"), v.literal("safety"), v.literal("other"),
);
const relationValidator = v.union(v.literal("resident"), v.literal("family"), v.literal("staff"), v.literal("other"));
const statusValidator = v.union(v.literal("open"), v.literal("investigating"), v.literal("resolved"));

function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

function resolveLocation(user: Doc<"users">, locationId?: Id<"locations">): Id<"locations"> | null {
  const id = isCorporate(user) ? locationId ?? defaultLocation(user) : user.locationId;
  return id && canAccessLocation(user, id) ? id : null;
}

export const list = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "grievances", "manage"))) return null;
    const locationId = resolveLocation(user, args.locationId);
    if (!locationId) return [];
    const rows = await ctx.db.query("grievances")
      .withIndex("by_location_and_received", (x) => x.eq("locationId", locationId))
      .order("desc")
      .take(150);
    const today = new Date().toISOString().slice(0, 10);
    return rows.map((g) => ({ ...g, dueDate: grievanceDue(g.receivedDate), overdue: isGrievanceOverdue(g, today) }));
  },
});

export const create = mutation({
  args: {
    locationId: v.optional(v.id("locations")),
    leadId: v.optional(v.id("leads")),
    filedByName: v.string(),
    filedByRelation: relationValidator,
    receivedDate: v.string(),
    category: categoryValidator,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) fail("UNAUTHENTICATED", "Please sign in");
    if (!(await can(ctx, user, "grievances", "edit"))) fail("FORBIDDEN", "Your role cannot log grievances");
    let locationId = resolveLocation(user, args.locationId);
    let residentName: string | undefined;
    if (args.leadId) {
      const lead = await ctx.db.get(args.leadId);
      if (!lead || !canAccessLocation(user, lead.locationId)) fail("NOT_FOUND", "Resident not found");
      locationId = lead.locationId ?? locationId;
      residentName = `${lead.firstName} ${lead.lastName}`;
    }
    if (!locationId) fail("BAD_REQUEST", "Choose a location");
    if (!args.filedByName.trim()) fail("BAD_REQUEST", "Who raised the grievance?");
    if (!args.description.trim()) fail("BAD_REQUEST", "Describe the grievance");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.receivedDate)) fail("BAD_REQUEST", "Pick the date received");
    const { locationId: _l, ...fields } = args;
    const id = await ctx.db.insert("grievances", {
      ...fields,
      filedByName: args.filedByName.trim(),
      description: args.description.trim(),
      locationId,
      residentName,
      status: "open",
      createdById: user._id,
      createdByName: user.name ?? "Staff",
    });
    await logAction(ctx, {
      action: "grievance.create", resourceType: "grievance", resourceId: id, resourceLabel: residentName ?? args.filedByName,
      description: `Logged a ${args.category} grievance from ${args.filedByName.trim()}`, leadId: args.leadId,
    });
    return id;
  },
});

export const updateStatus = mutation({
  args: { id: v.id("grievances"), status: statusValidator, resolution: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) fail("UNAUTHENTICATED", "Please sign in");
    if (!(await can(ctx, user, "grievances", "manage"))) fail("FORBIDDEN", "Only leadership and nursing can work grievances");
    const g = await ctx.db.get(args.id);
    if (!g || !canAccessLocation(user, g.locationId)) fail("NOT_FOUND", "Grievance not found");
    const resolution = args.resolution?.trim();
    if (args.status === "resolved" && !resolution) fail("BAD_REQUEST", "Record how the grievance was resolved");
    const resolved = args.status === "resolved";
    await ctx.db.patch(args.id, {
      status: args.status,
      resolution: resolved ? resolution : g.resolution,
      resolvedAt: resolved ? new Date().toISOString() : undefined,
      resolvedByName: resolved ? user.name ?? "Staff" : undefined,
    });
    await logAction(ctx, {
      action: "grievance.status_change", resourceType: "grievance", resourceId: args.id, resourceLabel: g.residentName ?? g.filedByName,
      description: `Moved grievance to ${args.status}`, before: { status: g.status }, after: { status: args.status, resolution: resolution ?? null },
      leadId: g.leadId,
    });
  },
});
