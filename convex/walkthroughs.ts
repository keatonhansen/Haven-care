import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";
import { can } from "./permissionGuard.ts";
import { fail, isDay, latestLoggableDay } from "./maintenanceAccess.ts";
import { logAction } from "./auditLog.ts";
import {
  MAX_NOTE, WALKERS, checkResults, itemLabel, resultStatusValidator, walkerStatus, walkerValidator, type Walker,
} from "./walkthroughLogic.ts";

const RECENT = 30;
/** Enough walks to cover the missed-walk lookback for both walkers. */
const STATUS_WINDOW = 40;
const VIEW_MESSAGE = "You don't have access to building walkthroughs";
const EDIT_MESSAGE = "Only the maintenance director and administrators can record walkthroughs";

const clip = (s: string | undefined, max = MAX_NOTE) => (s?.trim() ? s.trim().slice(0, max) : undefined);

/** The ED walks as an administrator; maintenance staff walk as the maintenance director. */
const defaultWalker = (user: Doc<"users">): Walker => (user.role === "maintenance" ? "maintenance" : "ed");

async function scope(ctx: QueryCtx | MutationCtx, requested: Id<"locations"> | undefined) {
  const user = await getCurrentUser(ctx);
  if (!user) return null;
  const locationId = await resolveLocation(ctx, user, requested);
  return { user, locationId };
}

export const overview = query({
  args: { locationId: v.optional(v.id("locations")), today: v.string() },
  handler: async (ctx, args) => {
    const s = await scope(ctx, args.locationId);
    if (!s) return null;
    const [canView, canEdit] = await Promise.all([can(ctx, s.user, "walkthroughs", "view"), can(ctx, s.user, "walkthroughs", "edit")]);
    if (!canView) return { locationId: s.locationId, allowed: false as const };
    if (!s.locationId) return { locationId: null, allowed: true as const, canEdit, statuses: [], walks: [], defaultWalker: defaultWalker(s.user) };
    if (!isDay(args.today)) fail("BAD_REQUEST", "Invalid date");
    const locationId = s.locationId;
    const walks = await ctx.db
      .query("walkthroughs")
      .withIndex("by_location_and_date", (q) => q.eq("locationId", locationId))
      .order("desc")
      .take(Math.max(RECENT, STATUS_WINDOW));
    return {
      locationId,
      allowed: true as const,
      canEdit,
      defaultWalker: defaultWalker(s.user),
      statuses: WALKERS.map((w) => walkerStatus(w, walks, args.today)),
      walks: walks.slice(0, RECENT).map((w) => ({
        _id: w._id, walker: w.walker, walkDate: w.walkDate, walkedByName: w.walkedByName,
        issueCount: w.issueCount, checked: w.results.length,
        workOrders: w.results.filter((r) => r.workOrderId).length,
      })),
    };
  },
});

/** One walk with its problems, photos and the work orders they became. */
export const get = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const id = ctx.db.normalizeId("walkthroughs", args.id);
    const walk = id ? await ctx.db.get("walkthroughs", id) : null;
    if (!walk) return null;
    if (!(await resolveLocation(ctx, user, walk.locationId)) || !(await can(ctx, user, "walkthroughs", "view"))) return null;
    const results = await Promise.all(walk.results.map(async (r) => {
      const order = r.workOrderId ? await ctx.db.get("work_orders", r.workOrderId) : null;
      const item = itemLabel(r.key);
      return {
        key: r.key, status: r.status, note: r.note ?? null,
        label: item?.label ?? r.key, area: item?.area ?? "",
        photoUrl: r.photoStorageId ? await ctx.storage.getUrl(r.photoStorageId) : null,
        workOrder: order ? { id: order._id, status: order.status } : null,
      };
    }));
    return {
      _id: walk._id, walker: walk.walker, walkDate: walk.walkDate, walkedByName: walk.walkedByName,
      completedAt: walk.completedAt, notes: walk.notes ?? null, issueCount: walk.issueCount, results,
    };
  },
});

async function requireEditor(ctx: MutationCtx, requested: Id<"locations"> | undefined) {
  const s = await scope(ctx, requested);
  if (!s) return fail("UNAUTHENTICATED", "Please sign in");
  if (!(await can(ctx, s.user, "walkthroughs", "edit"))) return fail("FORBIDDEN", EDIT_MESSAGE);
  if (!s.locationId) return fail("FORBIDDEN", "Pick a community you have access to");
  return { user: s.user, locationId: s.locationId };
}

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return fail("UNAUTHENTICATED", "Please sign in");
    if (!(await can(ctx, user, "walkthroughs", "edit"))) return fail("FORBIDDEN", EDIT_MESSAGE);
    return await ctx.storage.generateUploadUrl();
  },
});

/** Tells the community's maintenance staff and administrators about a new work order. */
async function notifyMaintenance(ctx: MutationCtx, locationId: Id<"locations">, orderId: Id<"work_orders">, body: string, by: Id<"users">) {
  const staff = await ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(300);
  for (const u of staff) {
    if (u._id === by || u.isActive === false || (u.role !== "maintenance" && u.role !== "admin")) continue;
    await ctx.db.insert("notifications", {
      userId: u._id, type: "work_order", title: "New Work Order: from walkthrough", body, workOrderId: orderId, createdBy: by,
    });
  }
}

export const record = mutation({
  args: {
    locationId: v.optional(v.id("locations")),
    walker: walkerValidator,
    walkDate: v.string(),
    notes: v.optional(v.string()),
    results: v.array(v.object({
      key: v.string(),
      status: resultStatusValidator,
      note: v.optional(v.string()),
      photoStorageId: v.optional(v.id("_storage")),
      workOrder: v.optional(v.union(v.literal("normal"), v.literal("urgent"))),
    })),
  },
  handler: async (ctx, args) => {
    const { user, locationId } = await requireEditor(ctx, args.locationId);
    if (!isDay(args.walkDate) || args.walkDate > latestLoggableDay()) fail("BAD_REQUEST", "Enter the walk date (not in the future)");
    const oldest = new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 10);
    if (args.walkDate < oldest) fail("BAD_REQUEST", "Walks older than two weeks can't be added");
    const problem = checkResults(args.results);
    if (problem) fail("BAD_REQUEST", problem);
    if (args.results.some((r) => r.workOrder && r.status !== "issue")) fail("BAD_REQUEST", "Only problems can become work orders");

    const walkerName = user.name ?? "Staff";
    const results = [];
    for (const r of args.results) {
      const note = clip(r.note);
      let workOrderId: Id<"work_orders"> | undefined;
      if (r.workOrder && note) {
        const item = itemLabel(r.key);
        const description = `${item?.label ?? r.key}: ${note}`;
        workOrderId = await ctx.db.insert("work_orders", {
          locationId, orderType: "general", priority: r.workOrder, description,
          location: item?.area, status: "open", createdBy: user._id, photoStorageId: r.photoStorageId,
        });
        await notifyMaintenance(ctx, locationId, workOrderId, `${r.workOrder === "urgent" ? "URGENT · " : ""}${description.slice(0, 120)}`, user._id);
      }
      results.push({ key: r.key, status: r.status, note, photoStorageId: r.photoStorageId, workOrderId });
    }
    const issueCount = results.filter((r) => r.status === "issue").length;
    const id = await ctx.db.insert("walkthroughs", {
      locationId, walker: args.walker, walkDate: args.walkDate, walkedById: user._id, walkedByName: walkerName,
      completedAt: new Date().toISOString(), results, issueCount, notes: clip(args.notes, 1000),
    });
    const orders = results.filter((r) => r.workOrderId).length;
    await logAction(ctx, {
      action: "create", resourceType: "walkthrough", resourceId: id, resourceLabel: args.walkDate,
      description: `Recorded ${args.walker === "ed" ? "ED" : "maintenance"} walkthrough: ${issueCount} problem${issueCount === 1 ? "" : "s"}, ${orders} work order${orders === 1 ? "" : "s"}`,
    });
    return { id, issueCount, workOrders: orders };
  },
});
