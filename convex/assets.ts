import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";
import { can } from "./permissionGuard.ts";
import { fail, isDay, latestLoggableDay } from "./maintenanceAccess.ts";
import { logAction } from "./auditLog.ts";
import type { Level } from "./permissionsLogic.ts";
import {
  MAX_TEXT, STATUS_LABELS, assetCategoryValidator, assetStatusValidator, checkAsset, eventKindValidator, tagCode,
} from "./assetLogic.ts";

const LIST_LIMIT = 500;
const HISTORY_LIMIT = 100;
const clip = (s: string | undefined, max = MAX_TEXT) => (s?.trim() ? s.trim().slice(0, max) : undefined);

async function me(ctx: QueryCtx | MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Please sign in");
  return user;
}

async function requireArea(ctx: QueryCtx | MutationCtx, user: Doc<"users">, need: Level) {
  if (!(await can(ctx, user, "assets", need))) {
    fail("FORBIDDEN", need === "manage" ? "Only maintenance and administrators can change the asset list" : "You can't log work on equipment");
  }
}

/** The asset if the person can see its community, else null. */
async function visibleAsset(ctx: QueryCtx | MutationCtx, user: Doc<"users">, rawId: string) {
  const id = ctx.db.normalizeId("assets", rawId);
  const asset = id ? await ctx.db.get("assets", id) : null;
  if (!asset || !(await resolveLocation(ctx, user, asset.locationId))) return null;
  return asset;
}

export const list = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    const [canView, canEdit, canManage] = await Promise.all(
      (["view", "edit", "manage"] as const).map((l) => can(ctx, user, "assets", l)),
    );
    if (!canView || !locationId) return { locationId, canView, canEdit, canManage, assets: [] };
    const rows = await ctx.db
      .query("assets")
      .withIndex("by_location_and_tag", (q) => q.eq("locationId", locationId))
      .order("desc")
      .take(LIST_LIMIT);
    return {
      locationId, canView, canEdit, canManage,
      assets: rows.map((a) => ({
        _id: a._id, tag: tagCode(a.tagNumber), name: a.name, category: a.category, status: a.status,
        area: a.area ?? null, warrantyEnds: a.warrantyEnds ?? null, model: a.model ?? null,
      })),
    };
  },
});

export const get = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const asset = await visibleAsset(ctx, user, args.id);
    if (!asset || !(await can(ctx, user, "assets", "view"))) return null;
    const [events, vendor, canEdit, canManage, photoUrl, location] = await Promise.all([
      ctx.db.query("asset_events").withIndex("by_asset_and_date", (q) => q.eq("assetId", asset._id)).order("desc").take(HISTORY_LIMIT),
      asset.vendorId ? ctx.db.get("vendors", asset.vendorId) : null,
      can(ctx, user, "assets", "edit"),
      can(ctx, user, "assets", "manage"),
      asset.photoStorageId ? ctx.storage.getUrl(asset.photoStorageId) : null,
      ctx.db.get("locations", asset.locationId),
    ]);
    const orders = await Promise.all(events.map((e) => (e.workOrderId ? ctx.db.get("work_orders", e.workOrderId) : null)));
    const spentCents = events.reduce((sum, e) => sum + (e.costCents ?? 0), 0);
    return {
      ...asset, tag: tagCode(asset.tagNumber), vendorName: vendor?.name ?? null, vendorPhone: vendor?.phone ?? null,
      photoUrl, canEdit, canManage, spentCents, locationName: location?.name ?? "",
      events: events.map((e, i) => ({
        _id: e._id, kind: e.kind, date: e.date, summary: e.summary, costCents: e.costCents ?? null, byName: e.byName,
        workOrder: orders[i] ? { status: orders[i].status } : null,
      })),
    };
  },
});

const assetFields = {
  name: v.string(),
  category: assetCategoryValidator,
  area: v.optional(v.string()),
  manufacturer: v.optional(v.string()),
  model: v.optional(v.string()),
  serialNumber: v.optional(v.string()),
  purchaseDate: v.optional(v.string()),
  warrantyEnds: v.optional(v.string()),
  costCents: v.optional(v.number()),
  vendorId: v.optional(v.id("vendors")),
  notes: v.optional(v.string()),
  photoStorageId: v.optional(v.id("_storage")),
};

type FieldArgs = {
  name: string; area?: string; manufacturer?: string; model?: string; serialNumber?: string;
  purchaseDate?: string; warrantyEnds?: string; costCents?: number; notes?: string;
};

function cleanFields(a: FieldArgs) {
  const problem = checkAsset(a);
  if (problem) fail("BAD_REQUEST", problem);
  const name = a.name.trim();
  return {
    name, nameLower: name.toLowerCase(), area: clip(a.area, 100), manufacturer: clip(a.manufacturer, 100), model: clip(a.model, 100),
    serialNumber: clip(a.serialNumber, 100), purchaseDate: a.purchaseDate || undefined, warrantyEnds: a.warrantyEnds || undefined,
    costCents: a.costCents, notes: clip(a.notes),
  };
}

export const create = mutation({
  args: { locationId: v.optional(v.id("locations")), ...assetFields },
  handler: async (ctx, args) => {
    const user = await me(ctx);
    await requireArea(ctx, user, "manage");
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return fail("FORBIDDEN", "Pick a community you have access to");
    const last = await ctx.db.query("assets").withIndex("by_location_and_tag", (q) => q.eq("locationId", locationId)).order("desc").first();
    const tagNumber = (last?.tagNumber ?? 0) + 1;
    const id = await ctx.db.insert("assets", {
      locationId, tagNumber, category: args.category, status: "in_service", vendorId: args.vendorId,
      photoStorageId: args.photoStorageId, createdBy: user._id, updatedAt: new Date().toISOString(), ...cleanFields(args),
    });
    await logAction(ctx, { action: "create", resourceType: "asset", resourceId: id, resourceLabel: tagCode(tagNumber), description: `Tagged ${args.name.trim()}` });
    return { id, tag: tagCode(tagNumber) };
  },
});

export const update = mutation({
  args: { id: v.id("assets"), ...assetFields },
  handler: async (ctx, { id, ...args }) => {
    const user = await me(ctx);
    await requireArea(ctx, user, "manage");
    const asset = await visibleAsset(ctx, user, id);
    if (!asset) return fail("NOT_FOUND", "Asset not found");
    await ctx.db.patch("assets", asset._id, {
      category: args.category, vendorId: args.vendorId, photoStorageId: args.photoStorageId ?? asset.photoStorageId,
      updatedAt: new Date().toISOString(), ...cleanFields(args),
    });
    return null;
  },
});

/** Changes status and records it in the history, with the reason. */
export const setStatus = mutation({
  args: { id: v.id("assets"), status: assetStatusValidator, reason: v.optional(v.string()), date: v.string() },
  handler: async (ctx, args) => {
    const user = await me(ctx);
    const asset = await visibleAsset(ctx, user, args.id);
    if (!asset) return fail("NOT_FOUND", "Asset not found");
    // Retiring removes equipment from the register, so it takes manage
    await requireArea(ctx, user, args.status === "retired" || asset.status === "retired" ? "manage" : "edit");
    if (args.status === asset.status) return null;
    if (!isDay(args.date) || args.date > latestLoggableDay()) fail("BAD_REQUEST", "Invalid date");
    const reason = clip(args.reason, 300);
    if (args.status !== "in_service" && !reason) fail("BAD_REQUEST", "Say what's wrong or why");
    await ctx.db.patch("assets", asset._id, { status: args.status, updatedAt: new Date().toISOString() });
    await ctx.db.insert("asset_events", {
      assetId: asset._id, locationId: asset.locationId, kind: "status", date: args.date,
      summary: `${STATUS_LABELS[asset.status]} → ${STATUS_LABELS[args.status]}${reason ? `: ${reason}` : ""}`,
      byId: user._id, byName: user.name ?? "Staff", createdAt: new Date().toISOString(),
    });
    return null;
  },
});

/** Logs a repair, inspection or service visit. Can open a work order for the repair at the same time. */
export const logEvent = mutation({
  args: {
    id: v.id("assets"),
    kind: eventKindValidator,
    date: v.string(),
    summary: v.string(),
    costCents: v.optional(v.number()),
    openWorkOrder: v.optional(v.union(v.literal("normal"), v.literal("urgent"))),
  },
  handler: async (ctx, args) => {
    const user = await me(ctx);
    await requireArea(ctx, user, "edit");
    const asset = await visibleAsset(ctx, user, args.id);
    if (!asset) return fail("NOT_FOUND", "Asset not found");
    if (args.kind === "status") fail("BAD_REQUEST", "Use the status buttons to change status");
    const summary = clip(args.summary, 500);
    if (!summary) fail("BAD_REQUEST", "Describe what was done or found");
    if (!isDay(args.date) || args.date > latestLoggableDay()) fail("BAD_REQUEST", "Enter the date (not in the future)");
    if (args.costCents !== undefined && (!Number.isInteger(args.costCents) || args.costCents < 0 || args.costCents > 10_000_000)) fail("BAD_REQUEST", "Enter a valid cost");
    let workOrderId: Id<"work_orders"> | undefined;
    if (args.openWorkOrder) {
      workOrderId = await ctx.db.insert("work_orders", {
        locationId: asset.locationId, orderType: "general", priority: args.openWorkOrder, status: "open",
        description: `${tagCode(asset.tagNumber)} ${asset.name}: ${summary}`, location: asset.area,
        vendorId: asset.vendorId, createdBy: user._id,
      });
      if (asset.status === "in_service") await ctx.db.patch("assets", asset._id, { status: "needs_repair", updatedAt: new Date().toISOString() });
    }
    await ctx.db.insert("asset_events", {
      assetId: asset._id, locationId: asset.locationId, kind: args.kind, date: args.date, summary: summary!,
      costCents: args.costCents, workOrderId, byId: user._id, byName: user.name ?? "Staff", createdAt: new Date().toISOString(),
    });
    return { workOrderId: workOrderId ?? null };
  },
});

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await me(ctx);
    await requireArea(ctx, user, "manage");
    return await ctx.storage.generateUploadUrl();
  },
});
