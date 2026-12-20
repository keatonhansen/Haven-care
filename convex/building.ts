import { opsMutation as mutation, opsQuery as query } from "./residentServer";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, getCurrentUser, resolveLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { DRILL_SHIFTS, SAFETY_ITEMS, WATER_MAX_F, WATER_MIN_F, quarterOf, waterInRange } from "./buildingLogic.ts";

const LEADERSHIP = new Set(["corporate", "admin"]);
const MAX_TEXT = 1000;
const fail = (code: string, message: string): never => { throw new ConvexError({ code, message }); };
const clip = (s: string | undefined) => (s?.trim() ? s.trim().slice(0, MAX_TEXT) : undefined);
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const today = () => new Date().toISOString().slice(0, 10);

async function requireUser(ctx: QueryCtx | MutationCtx): Promise<Doc<"users">> {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Please sign in");
  return user;
}

async function requireLocation(ctx: QueryCtx | MutationCtx, user: Doc<"users">, requested: Id<"locations"> | undefined) {
  const id = await resolveLocation(ctx, user, requested);
  if (!id) return fail("FORBIDDEN", "Pick a community you have access to");
  return id;
}

// ─── Hot water ────────────────────────────────────────────────────────────────

export const listWaterTemps = query({
  args: { locationId: v.optional(v.id("locations")), sinceIso: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return { locationId: null, readings: [], areas: [] };
    const readings = await ctx.db
      .query("water_temps")
      .withIndex("by_location_and_reading", (q) => q.eq("locationId", locationId).gte("readingAt", args.sinceIso))
      .order("desc")
      .take(300);
    const recent = readings.length > 0 ? readings : await ctx.db
      .query("water_temps").withIndex("by_location_and_reading", (q) => q.eq("locationId", locationId)).order("desc").take(50);
    return { locationId, readings, areas: [...new Set(recent.map((r) => r.area))].sort() };
  },
});

export const recordWaterTemp = mutation({
  args: {
    locationId: v.optional(v.id("locations")),
    area: v.string(),
    readingAt: v.string(),
    tempF: v.number(),
    actionTaken: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const locationId = await requireLocation(ctx, user, args.locationId);
    const area = args.area.trim().slice(0, 100);
    if (!area) fail("BAD_REQUEST", "Name where you checked, e.g. \"Room 112 sink\"");
    if (!Number.isFinite(args.tempF) || args.tempF < 32 || args.tempF > 212) fail("BAD_REQUEST", "Enter the temperature in °F");
    const at = new Date(args.readingAt);
    if (Number.isNaN(at.getTime())) fail("BAD_REQUEST", "Invalid reading time");
    if (at.getTime() > Date.now() + 5 * 60_000) fail("BAD_REQUEST", "Reading time can't be in the future");
    const inRange = waterInRange(args.tempF);
    const actionTaken = clip(args.actionTaken);
    if (!inRange && !actionTaken) fail("BAD_REQUEST", `Out of range (${WATER_MIN_F}–${WATER_MAX_F} °F). Describe what you did.`);
    await ctx.db.insert("water_temps", {
      locationId, area, readingAt: at.toISOString(), tempF: Math.round(args.tempF * 10) / 10, inRange, actionTaken,
      recordedBy: user._id, recordedByName: user.name ?? "Staff",
    });
    return { inRange };
  },
});

// ─── Safety inspections ───────────────────────────────────────────────────────

export const listInspections = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    const canRecord = !!user.role && LEADERSHIP.has(user.role);
    if (!locationId) return { locationId: null, inspections: [], canRecord };
    const inspections = await ctx.db
      .query("safety_inspections")
      .withIndex("by_location_and_date", (q) => q.eq("locationId", locationId))
      .order("desc")
      .take(24);
    return { locationId, inspections, canRecord };
  },
});

const VALID_KEYS = new Set<string>(SAFETY_ITEMS.map((i) => i.key));

export const recordInspection = mutation({
  args: {
    locationId: v.optional(v.id("locations")),
    inspectionDate: v.string(),
    results: v.array(v.object({ key: v.string(), ok: v.boolean(), note: v.optional(v.string()) })),
    followUp: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user.role || !LEADERSHIP.has(user.role)) fail("FORBIDDEN", "Only the administrator can record safety inspections");
    const locationId = await requireLocation(ctx, user, args.locationId);
    if (!isDate(args.inspectionDate) || args.inspectionDate > today()) fail("BAD_REQUEST", "Enter the inspection date (not in the future)");
    const results = args.results.filter((r) => VALID_KEYS.has(r.key)).map((r) => ({ key: r.key, ok: r.ok, note: clip(r.note) }));
    if (results.length === 0) fail("BAD_REQUEST", "Check at least one item");
    const problems = results.filter((r) => !r.ok);
    if (problems.some((r) => !r.note)) fail("BAD_REQUEST", "Describe each problem you found");
    const followUp = clip(args.followUp);
    const id = await ctx.db.insert("safety_inspections", {
      locationId, inspectionDate: args.inspectionDate, inspectorName: user.name ?? "Administrator", results, followUp, recordedBy: user._id,
    });
    await logAction(ctx, {
      action: "create", resourceType: "safety_inspection", resourceId: id, resourceLabel: args.inspectionDate,
      description: `Recorded safety inspection (${problems.length} problem${problems.length === 1 ? "" : "s"} found)`,
    });
    return id;
  },
});

// ─── Fire drills ──────────────────────────────────────────────────────────────

/** Drills for one community and year. */
export const listDrills = query({
  args: { locationId: v.optional(v.id("locations")), year: v.number() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return { locationId: null, drills: [] };
    const drills = (await ctx.db.query("fire_drills").withIndex("by_year", (q) => q.eq("year", args.year)).take(300))
      .filter((d) => d.locationId === locationId);
    return { locationId, drills: drills.sort((a, b) => b.drillDate.localeCompare(a.drillDate)) };
  },
});

/** Current residents, for the evacuation roster. */
export const evacuationRoster = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return [];
    const residents = await ctx.db
      .query("leads")
      .withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "moved_in"))
      .take(300);
    return residents
      .map((r) => ({ leadId: r._id, name: `${r.firstName} ${r.lastName}`.trim(), room: r.unitNumber ?? null, mobility: r.mobilityAids ?? null }))
      .sort((a, b) => (a.room ?? "").localeCompare(b.room ?? "", undefined, { numeric: true }) || a.name.localeCompare(b.name));
  },
});

const abilityV = v.union(v.literal("independent"), v.literal("assisted"), v.literal("unable"));

export const logDrill = mutation({
  args: {
    locationId: v.optional(v.id("locations")),
    drillType: v.union(v.literal("fire"), v.literal("disaster")),
    drillDate: v.string(),
    shift: v.union(v.literal("day"), v.literal("evening"), v.literal("night"), v.literal("all")),
    conductedBy: v.string(),
    participantCount: v.optional(v.number()),
    evacuationTimeMinutes: v.optional(v.number()),
    issues: v.optional(v.string()),
    correctiveActions: v.optional(v.string()),
    notes: v.optional(v.string()),
    evacuations: v.array(v.object({ leadId: v.id("leads"), ability: abilityV, note: v.optional(v.string()) })),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const locationId = await requireLocation(ctx, user, args.locationId);
    if (!isDate(args.drillDate) || args.drillDate > today()) fail("BAD_REQUEST", "Enter the drill date (not in the future)");
    if (args.drillType === "fire" && !(DRILL_SHIFTS as readonly string[]).includes(args.shift)) fail("BAD_REQUEST", "Pick the shift the fire drill was on");
    const conductedBy = args.conductedBy.trim().slice(0, 120);
    if (!conductedBy) fail("BAD_REQUEST", "Enter who ran the drill");
    if (args.participantCount !== undefined && (!Number.isInteger(args.participantCount) || args.participantCount < 0)) fail("BAD_REQUEST", "Participants must be a whole number");
    if (args.evacuationTimeMinutes !== undefined && !(args.evacuationTimeMinutes >= 0 && args.evacuationTimeMinutes < 600)) fail("BAD_REQUEST", "Enter the evacuation time in minutes");

    const evacuations = [];
    for (const e of args.evacuations) {
      const lead = await ctx.db.get(e.leadId);
      if (!lead || lead.locationId !== locationId) fail("BAD_REQUEST", "A resident on the roster isn't at this community");
      if (lead && e.ability !== "independent" && !e.note?.trim()) fail("BAD_REQUEST", `Describe the help ${lead.firstName} needed`);
      if (lead) evacuations.push({ leadId: lead._id, name: `${lead.firstName} ${lead.lastName}`.trim(), ability: e.ability, note: clip(e.note) });
    }

    return ctx.db.insert("fire_drills", {
      locationId,
      drillType: args.drillType,
      drillDate: args.drillDate,
      shift: args.drillType === "disaster" ? "all" : args.shift,
      quarter: args.drillType === "fire" ? quarterOf(args.drillDate) : undefined,
      year: Number(args.drillDate.slice(0, 4)),
      conductedBy,
      participantCount: args.participantCount,
      evacuationTimeMinutes: args.evacuationTimeMinutes,
      issues: clip(args.issues),
      correctiveActions: clip(args.correctiveActions),
      notes: clip(args.notes),
      evacuations: evacuations.length ? evacuations : undefined,
      createdBy: user._id,
    });
  },
});

export const deleteDrill = mutation({
  args: { id: v.id("fire_drills") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user.role || !LEADERSHIP.has(user.role)) fail("FORBIDDEN", "Only the administrator can delete drills");
    const drill = await ctx.db.get(args.id);
    if (!drill || (drill.locationId && !canAccessLocation(user, drill.locationId))) return fail("NOT_FOUND", "Drill not found");
    await ctx.db.delete(args.id);
    await logAction(ctx, {
      action: "delete", resourceType: "fire_drill", resourceId: args.id, resourceLabel: drill.drillDate,
      before: { drillType: drill.drillType, drillDate: drill.drillDate, shift: drill.shift, conductedBy: drill.conductedBy },
      description: `Deleted ${drill.drillType} drill from ${drill.drillDate}`,
    });
  },
});

/** Latest dates per log, for compliance checks. Exported for compliance.ts. */
export async function buildingStatus(ctx: QueryCtx, locationId: Id<"locations">, sinceIso: string) {
  const water = await ctx.db.query("water_temps").withIndex("by_location_and_reading", (q) => q.eq("locationId", locationId)).order("desc").first();
  const outOfRange = (await ctx.db
    .query("water_temps")
    .withIndex("by_location_and_reading", (q) => q.eq("locationId", locationId).gte("readingAt", sinceIso))
    .take(200)).filter((w) => !w.inRange).length;
  const inspection = await ctx.db.query("safety_inspections").withIndex("by_location_and_date", (q) => q.eq("locationId", locationId)).order("desc").first();
  return { lastWater: water?.readingAt ?? null, outOfRange, lastInspection: inspection?.inspectionDate ?? null };
}
