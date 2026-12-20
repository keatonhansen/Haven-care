import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, isCorporate, resolveLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import {
  canEditMaintenance, fail, latestLoggableDay, requireLocation, requireMaintenanceEditor, requireUser,
} from "./maintenanceAccess.ts";
import { LOG_KINDS, LOG_LABEL, MAX_VEHICLES, validateLog, validateTraining, validateVehicle } from "./vehiclesLogic.ts";

import { isFeatureOn, requireFeature } from "./featureGuard.ts";

const FEATURE = "vehicles";
const PAGE_SIZE = 25;
const NO_ACCESS = "Only maintenance staff and administrators can manage vehicles";
const SERVICE_KINDS = LOG_KINDS.filter((k) => k !== "inspection");

/** The Executive Director is the community administrator; corporate can approve too. */
const canApprove = (user: Doc<"users">) => user.role === "admin" || isCorporate(user);

const clean = (s: string | undefined) => s?.trim() || undefined;
const clampLimit = (n: number | undefined) => Math.min(Math.max(1, Math.floor(n ?? PAGE_SIZE)), 200);

const vehicleFields = {
  name: v.string(),
  plate: v.optional(v.string()),
  seats: v.optional(v.number()),
  wheelchair: v.boolean(),
};

const logKind = v.union(v.literal("inspection"), v.literal("oil"), v.literal("tires_brakes"), v.literal("repair"), v.literal("other"));

export async function vehicleSummary(ctx: QueryCtx, vehicle: Doc<"vehicles">) {
  const latestOf = (kind: Doc<"vehicle_logs">["kind"]) =>
    ctx.db
      .query("vehicle_logs")
      .withIndex("by_vehicle_and_kind_and_date", (q) => q.eq("vehicleId", vehicle._id).eq("kind", kind))
      .order("desc")
      .first();
  const [inspection, services, recent] = await Promise.all([
    latestOf("inspection"),
    Promise.all(SERVICE_KINDS.map(latestOf)),
    ctx.db.query("vehicle_logs").withIndex("by_vehicle_and_date", (q) => q.eq("vehicleId", vehicle._id)).order("desc").take(10),
  ]);
  const found = services.filter((s): s is Doc<"vehicle_logs"> => s !== null).sort((a, b) => b.date.localeCompare(a.date));
  const lastService = found[0] ?? null;
  const scheduled = found.find((s) => s.nextDueDate || s.nextDueMiles !== undefined) ?? null;
  const miles = [...recent, ...found, ...(inspection ? [inspection] : [])]
    .map((l) => l.mileage)
    .filter((m): m is number => m !== undefined);
  return {
    ...vehicle,
    lastInspection: inspection ? { date: inspection.date, passed: inspection.passed !== false, notes: inspection.notes ?? null } : null,
    lastService: lastService ? { date: lastService.date, kind: lastService.kind, mileage: lastService.mileage ?? null } : null,
    nextDue: scheduled ? { nextDueDate: scheduled.nextDueDate, nextDueMiles: scheduled.nextDueMiles } : null,
    currentMiles: miles.length > 0 ? Math.max(...miles) : null,
  };
}

export type VehicleRow = Awaited<ReturnType<typeof vehicleSummary>>;

/** Vehicles with their inspection and service status, and what the user may change. */
export const overview = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return { locationId: null, vehicles: [], canEdit: false, canApprove: false };
    if (!(await isFeatureOn(ctx, locationId, FEATURE))) return { locationId: null, vehicles: [], canEdit: false, canApprove: false };
    const vehicles = await ctx.db
      .query("vehicles")
      .withIndex("by_location_and_active", (q) => q.eq("locationId", locationId).eq("active", true))
      .take(MAX_VEHICLES);
    return {
      locationId,
      vehicles: await Promise.all(vehicles.map((x) => vehicleSummary(ctx, x))),
      canEdit: canEditMaintenance(user),
      canApprove: canApprove(user),
    };
  },
});

export const vehicleLogs = query({
  args: { vehicleId: v.id("vehicles"), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const vehicle = await ctx.db.get("vehicles", args.vehicleId);
    if (!vehicle || !(await resolveLocation(ctx, user, vehicle.locationId))) return [];
    if (!(await isFeatureOn(ctx, vehicle.locationId, FEATURE))) return [];
    const logs = await ctx.db
      .query("vehicle_logs")
      .withIndex("by_vehicle_and_date", (q) => q.eq("vehicleId", args.vehicleId))
      .order("desc")
      .take(clampLimit(args.limit));
    const editor = canEditMaintenance(user);
    return logs.map((l) => ({ ...l, canDelete: editor || l.loggedById === user._id }));
  },
});

/** Active staff at the community, for the driver training picker. */
export const staffOptions = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args): Promise<{ _id: Id<"users">; name: string; isDriver: boolean }[]> => {
    const user = await getCurrentUser(ctx);
    if (!user) return [];
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return [];
    if (!(await isFeatureOn(ctx, locationId, FEATURE))) return [];
    const staff = await ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(500);
    return staff
      .filter((s) => s.role && s.isActive !== false)
      .map((s) => ({ _id: s._id, name: s.name ?? s.email ?? "Staff", isDriver: s.role === "driver" }))
      .sort((a, b) => Number(b.isDriver) - Number(a.isDriver) || a.name.localeCompare(b.name));
  },
});

export const trainings = query({
  args: { locationId: v.optional(v.id("locations")), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return [];
    if (!(await isFeatureOn(ctx, locationId, FEATURE))) return [];
    const rows = await ctx.db
      .query("driver_trainings")
      .withIndex("by_location_and_date", (q) => q.eq("locationId", locationId))
      .order("desc")
      .take(clampLimit(args.limit));
    const editor = canEditMaintenance(user);
    return rows.map((r) => ({ ...r, canDelete: editor || r.loggedById === user._id }));
  },
});

export const saveVehicle = mutation({
  args: { locationId: v.optional(v.id("locations")), id: v.optional(v.id("vehicles")), ...vehicleFields },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    requireMaintenanceEditor(user, NO_ACCESS);
    const locationId = await requireLocation(ctx, user, args.locationId);
    await requireFeature(ctx, locationId, FEATURE);
    const err = validateVehicle(args);
    if (err) fail("BAD_REQUEST", err);
    const fields = { name: args.name.trim(), plate: clean(args.plate), seats: args.seats, wheelchair: args.wheelchair };
    if (args.id) {
      const existing = await ctx.db.get("vehicles", args.id);
      if (!existing || existing.locationId !== locationId || !existing.active) return fail("NOT_FOUND", "Vehicle not found");
      await ctx.db.patch("vehicles", args.id, fields);
      await logAction(ctx, { action: "update", resourceType: "vehicle", resourceId: args.id, resourceLabel: fields.name, description: `Updated vehicle ${fields.name}` });
      return args.id;
    }
    const current = await ctx.db
      .query("vehicles")
      .withIndex("by_location_and_active", (q) => q.eq("locationId", locationId).eq("active", true))
      .take(MAX_VEHICLES);
    if (current.length >= MAX_VEHICLES) fail("BAD_REQUEST", `You can list up to ${MAX_VEHICLES} vehicles`);
    const id = await ctx.db.insert("vehicles", { locationId, ...fields, active: true });
    await logAction(ctx, { action: "create", resourceType: "vehicle", resourceId: id, resourceLabel: fields.name, description: `Added vehicle ${fields.name}` });
    return id;
  },
});

/** Retired, not deleted, so its inspection and service history stays on record. */
export const retireVehicle = mutation({
  args: { id: v.id("vehicles") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    requireMaintenanceEditor(user, NO_ACCESS);
    const vehicle = await ctx.db.get("vehicles", args.id);
    if (!vehicle) return fail("NOT_FOUND", "Vehicle not found");
    await requireLocation(ctx, user, vehicle.locationId);
    await requireFeature(ctx, vehicle.locationId, FEATURE);
    await ctx.db.patch("vehicles", args.id, { active: false });
    await logAction(ctx, { action: "delete", resourceType: "vehicle", resourceId: args.id, resourceLabel: vehicle.name, description: `Retired vehicle ${vehicle.name}` });
    return null;
  },
});

/** Anyone at the community can log an inspection or service (drivers do the weekly checks). */
export const logVehicle = mutation({
  args: {
    vehicleId: v.id("vehicles"), kind: logKind, date: v.string(), mileage: v.optional(v.number()),
    passed: v.optional(v.boolean()), nextDueDate: v.optional(v.string()), nextDueMiles: v.optional(v.number()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const vehicle = await ctx.db.get("vehicles", args.vehicleId);
    if (!vehicle || !vehicle.active) return fail("NOT_FOUND", "Vehicle not found");
    const locationId = await requireLocation(ctx, user, vehicle.locationId);
    await requireFeature(ctx, locationId, FEATURE);
    const err = validateLog(args, latestLoggableDay());
    if (err) fail("BAD_REQUEST", err);
    const inspection = args.kind === "inspection";
    const id = await ctx.db.insert("vehicle_logs", {
      locationId, vehicleId: vehicle._id, kind: args.kind, date: args.date, mileage: args.mileage,
      passed: inspection ? args.passed : undefined,
      nextDueDate: inspection ? undefined : clean(args.nextDueDate),
      nextDueMiles: inspection ? undefined : args.nextDueMiles,
      notes: clean(args.notes), loggedById: user._id, loggedByName: user.name ?? "Staff",
    });
    if (inspection && args.passed === false) {
      await logAction(ctx, {
        action: "create", resourceType: "vehicle_log", resourceId: id, resourceLabel: vehicle.name,
        description: `${vehicle.name} failed its inspection on ${args.date}`,
      });
    }
    return id;
  },
});

export const deleteLog = mutation({
  args: { id: v.id("vehicle_logs") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const log = await ctx.db.get("vehicle_logs", args.id);
    if (!log) return fail("NOT_FOUND", "Entry not found");
    await requireLocation(ctx, user, log.locationId);
    await requireFeature(ctx, log.locationId, FEATURE);
    if (log.loggedById !== user._id && !canEditMaintenance(user)) fail("FORBIDDEN", "Only the person who logged it or an administrator can remove it");
    await ctx.db.delete("vehicle_logs", args.id);
    await logAction(ctx, {
      action: "delete", resourceType: "vehicle_log", resourceId: args.id,
      before: { date: log.date, kind: log.kind, mileage: log.mileage },
      description: `Removed ${LOG_LABEL[log.kind].toLowerCase()} from ${log.date}`,
    });
    return null;
  },
});

export const logTraining = mutation({
  args: {
    locationId: v.optional(v.id("locations")), staffId: v.id("users"), date: v.string(), topic: v.string(),
    expires: v.optional(v.string()), notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!canEditMaintenance(user)) fail("FORBIDDEN", "Only maintenance staff and administrators can log driver training");
    const locationId = await requireLocation(ctx, user, args.locationId);
    await requireFeature(ctx, locationId, FEATURE);
    const staff = await ctx.db.get("users", args.staffId);
    if (!staff || staff.locationId !== locationId || staff.isActive === false) return fail("NOT_FOUND", "Pick a staff member from the list");
    const staffName = staff.name ?? staff.email ?? "Staff";
    const err = validateTraining({ ...args, staffName }, latestLoggableDay());
    if (err) fail("BAD_REQUEST", err);
    const id = await ctx.db.insert("driver_trainings", {
      locationId, staffId: staff._id, staffName, date: args.date, topic: args.topic.trim(),
      expires: clean(args.expires), notes: clean(args.notes), loggedById: user._id, loggedByName: user.name ?? "Staff",
    });
    await logAction(ctx, { action: "create", resourceType: "driver_training", resourceId: id, resourceLabel: staffName, description: `Logged driver training for ${staffName}` });
    return id;
  },
});

/** The Executive Director signs off. Nobody can approve their own training. */
export const approveTraining = mutation({
  args: { id: v.id("driver_trainings") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!canApprove(user)) fail("FORBIDDEN", "Only the Executive Director can approve driver training");
    const row = await ctx.db.get("driver_trainings", args.id);
    if (!row) return fail("NOT_FOUND", "Training not found");
    await requireLocation(ctx, user, row.locationId);
    await requireFeature(ctx, row.locationId, FEATURE);
    if (row.staffId === user._id) fail("FORBIDDEN", "You can't approve your own training");
    if (row.approvedAt) fail("CONFLICT", "This training is already approved");
    await ctx.db.patch("driver_trainings", args.id, {
      approvedById: user._id, approvedByName: user.name ?? "Executive Director", approvedAt: new Date().toISOString(),
    });
    await logAction(ctx, { action: "approve", resourceType: "driver_training", resourceId: args.id, resourceLabel: row.staffName, description: `Approved driver training for ${row.staffName}` });
    return null;
  },
});

/** Approved training is a signed record: only the Executive Director can remove it. */
export const deleteTraining = mutation({
  args: { id: v.id("driver_trainings") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const row = await ctx.db.get("driver_trainings", args.id);
    if (!row) return fail("NOT_FOUND", "Training not found");
    await requireLocation(ctx, user, row.locationId);
    await requireFeature(ctx, row.locationId, FEATURE);
    const allowed = row.approvedAt ? canApprove(user) : canEditMaintenance(user) || row.loggedById === user._id;
    if (!allowed) fail("FORBIDDEN", row.approvedAt ? "Only the Executive Director can remove approved training" : "Only the person who logged it or an administrator can remove it");
    await ctx.db.delete("driver_trainings", args.id);
    await logAction(ctx, {
      action: "delete", resourceType: "driver_training", resourceId: args.id, resourceLabel: row.staffName,
      before: { date: row.date, topic: row.topic, approved: !!row.approvedAt },
      description: `Removed driver training for ${row.staffName} from ${row.date}`,
    });
    return null;
  },
});
