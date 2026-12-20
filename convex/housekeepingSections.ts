import { opsQuery as query, opsMutation as mutation } from "./residentServer";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { effectivePlan, weekdayOf, type CleaningFrequency } from "./housekeepingLogic.ts";
import { cleaningsPerWeek, compareRooms, MAX_ROOMS, validatePlan } from "./housekeepingSectionsLogic.ts";

// Same people who may change residents' cleaning plans
const PLANNERS = new Set(["corporate", "admin", "housekeeper", "nursing"]);
const MAX_RESIDENTS = 500;
const MAX_STAFF = 300;
const MAX_ZONE_LOGS = 200;
// Absences older than this are dropped on save so the plan document stays small
const ABSENCE_KEEP_DAYS = 14;

const sectionV = v.object({ name: v.string(), staffId: v.optional(v.id("users")) });
const roomV = v.object({ roomNumber: v.string(), section: v.number() });
const zoneV = v.object({ name: v.string(), section: v.number() });

async function requireStaff(ctx: QueryCtx | MutationCtx): Promise<Doc<"users">> {
  const user = await getCurrentUser(ctx);
  if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  if (!user.role) throw new ConvexError({ message: "Staff access only", code: "FORBIDDEN" });
  return user;
}

async function requireLocation(ctx: QueryCtx | MutationCtx, user: Doc<"users">, requested: Id<"locations">) {
  const locationId = await resolveLocation(ctx, user, requested);
  if (!locationId) throw new ConvexError({ message: "You don't have access to this community", code: "FORBIDDEN" });
  return locationId;
}

function requirePlanner(user: Doc<"users">) {
  if (!PLANNERS.has(user.role ?? "")) {
    throw new ConvexError({ message: "Only housekeeping leads, nurses or admins can change sections", code: "FORBIDDEN" });
  }
}

function checkDate(date: string) {
  try {
    weekdayOf(date);
  } catch {
    throw new ConvexError({ message: "Date must be YYYY-MM-DD", code: "BAD_REQUEST" });
  }
}

export type PlannerResident = {
  leadId: Id<"leads">;
  name: string;
  careLevel: string | null;
  frequency: CleaningFrequency;
  cleaningDays: number[];
  laundryService: boolean;
  laundryDay: number;
};

export type PlannerApartment = {
  roomNumber: string;
  wing: string | null;
  /** From the census board; "occupied" when the apartment only exists on a resident record */
  status: "available" | "occupied" | "reserved" | "maintenance";
  residents: PlannerResident[];
  /** Room cleanings per week from the residents' plans (0 when vacant) */
  weight: number;
};

export type Absence = { date: string; section: number; reason: string };

export type PlannerData = {
  locationId: Id<"locations">;
  canEdit: boolean;
  myId: Id<"users">;
  apartments: PlannerApartment[];
  /** Current residents with no apartment number, so they can't be placed in a section */
  unplacedResidents: number;
  staff: { _id: Id<"users">; name: string }[];
  plan: {
    sections: { name: string; staffId?: Id<"users"> }[];
    rooms: { roomNumber: string; section: number }[];
    zones: { name: string; section: number }[];
    absences: Absence[];
    updatedAt: string;
    updatedByName: string;
  } | null;
};

/** Everything the section planner needs for one community. */
export const planner = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args): Promise<PlannerData | null> => {
    const user = await getCurrentUser(ctx);
    if (!user || !user.role) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return null;

    const [rooms, residents, schedules, plan, users] = await Promise.all([
      ctx.db.query("rooms").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(MAX_ROOMS),
      ctx.db
        .query("leads")
        .withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "moved_in"))
        .take(MAX_RESIDENTS),
      ctx.db.query("housekeeping_schedules").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(MAX_RESIDENTS * 2),
      ctx.db.query("housekeeping_section_plans").withIndex("by_location", (q) => q.eq("locationId", locationId)).first(),
      ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(MAX_STAFF),
    ]);

    const scheduleByLead = new Map(schedules.map((s) => [s.leadId, s]));
    const apartments = new Map<string, PlannerApartment>();
    for (const r of rooms) {
      const key = r.roomNumber.trim();
      if (key && !apartments.has(key)) apartments.set(key, { roomNumber: key, wing: r.wing ?? null, status: r.status, residents: [], weight: 0 });
    }
    let unplacedResidents = 0;
    for (const r of residents) {
      const key = r.unitNumber?.trim();
      if (!key) {
        unplacedResidents += 1;
        continue;
      }
      const plan = effectivePlan(scheduleByLead.get(r._id), r._id, r.careLevel);
      const apt = apartments.get(key) ?? { roomNumber: key, wing: null, status: "occupied" as const, residents: [], weight: 0 };
      apt.residents.push({
        leadId: r._id,
        name: `${r.firstName} ${r.lastName}`.trim(),
        careLevel: r.careLevel ?? null,
        frequency: plan.frequency,
        cleaningDays: plan.cleaningDays,
        laundryService: r.laundryService ?? false,
        laundryDay: plan.laundryDay,
      });
      // Couples share one apartment, so the room is cleaned on the busiest plan's schedule
      apt.weight = Math.max(apt.weight, cleaningsPerWeek(plan.frequency, plan.cleaningDays));
      apartments.set(key, apt);
    }

    const updater = plan ? await ctx.db.get("users", plan.updatedBy) : null;
    return {
      locationId,
      canEdit: PLANNERS.has(user.role),
      myId: user._id,
      apartments: [...apartments.values()].sort((a, b) => compareRooms(a.roomNumber, b.roomNumber)),
      unplacedResidents,
      staff: users
        .filter((u) => u.role === "housekeeper" && u.isActive !== false)
        .map((u) => ({ _id: u._id, name: u.name ?? u.email ?? "Housekeeper" }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      plan: plan
        ? {
            sections: plan.sections,
            rooms: plan.rooms,
            zones: plan.zones,
            absences: plan.absences,
            updatedAt: plan.updatedAt ?? new Date(plan._creationTime).toISOString(),
            updatedByName: updater?.name ?? updater?.email ?? "Staff",
          }
        : null,
    };
  },
});

function pruneAbsences(absences: Doc<"housekeeping_section_plans">["absences"], sections: number) {
  const cutoff = new Date(Date.now() - ABSENCE_KEEP_DAYS * 864e5).toISOString().slice(0, 10);
  return absences.filter((a) => a.date >= cutoff && a.section < sections);
}

/** Save the whole split. The planner sends the full plan after each change. */
export const savePlan = mutation({
  args: {
    locationId: v.id("locations"),
    sections: v.array(sectionV),
    rooms: v.array(roomV),
    zones: v.array(zoneV),
  },
  handler: async (ctx, args): Promise<null> => {
    const user = await requireStaff(ctx);
    requirePlanner(user);
    const locationId = await requireLocation(ctx, user, args.locationId);
    const problem = validatePlan(args);
    if (problem) throw new ConvexError({ message: problem, code: "BAD_REQUEST" });

    // A section can only be linked to staff who work at this community
    for (const s of args.sections) {
      if (!s.staffId) continue;
      const staff = await ctx.db.get("users", s.staffId);
      if (!staff?.role || staff.locationId !== locationId) {
        throw new ConvexError({ message: "Pick a housekeeper from this community", code: "BAD_REQUEST" });
      }
    }
    const sections = args.sections.map((s) => ({ name: s.name.trim(), ...(s.staffId ? { staffId: s.staffId } : {}) }));
    const rooms = args.rooms.map((r) => ({ roomNumber: r.roomNumber.trim(), section: r.section }));
    const zones = args.zones.map((z) => ({ name: z.name.trim(), section: z.section }));
    const existing = await ctx.db.query("housekeeping_section_plans").withIndex("by_location", (q) => q.eq("locationId", locationId)).first();
    const updatedAt = new Date().toISOString();

    if (existing) {
      await ctx.db.patch("housekeeping_section_plans", existing._id, { sections, rooms, zones, absences: pruneAbsences(existing.absences, sections.length), updatedBy: user._id, updatedAt });
    } else {
      await ctx.db.insert("housekeeping_section_plans", { locationId, sections, rooms, zones, absences: [], updatedBy: user._id, updatedAt });
      // Log only the first save; later edits happen many times a minute while dragging
      await logAction(ctx, {
        action: "housekeeping.sections.create",
        resourceType: "housekeeping",
        resourceLabel: "Section plan",
        description: `Created a housekeeping section plan for ${sections.length} housekeepers`,
      });
    }
    return null;
  },
});

/** Mark a housekeeper out (or back) for a day so their rooms are covered. */
export const setAbsence = mutation({
  args: {
    locationId: v.id("locations"),
    date: v.string(),
    section: v.number(),
    reason: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args): Promise<null> => {
    const user = await requireStaff(ctx);
    requirePlanner(user);
    checkDate(args.date);
    const locationId = await requireLocation(ctx, user, args.locationId);
    const plan = await ctx.db.query("housekeeping_section_plans").withIndex("by_location", (q) => q.eq("locationId", locationId)).first();
    if (!plan) throw new ConvexError({ message: "Set up sections first", code: "NOT_FOUND" });
    if (!Number.isInteger(args.section) || args.section < 0 || args.section >= plan.sections.length) {
      throw new ConvexError({ message: "That section doesn't exist", code: "BAD_REQUEST" });
    }
    const reason = args.reason?.trim().slice(0, 60);
    if (args.reason !== null && !reason) throw new ConvexError({ message: "Add a reason", code: "BAD_REQUEST" });

    const others = plan.absences.filter((a) => !(a.date === args.date && a.section === args.section));
    const absences = reason ? [...others, { date: args.date, section: args.section, reason }] : others;
    await ctx.db.patch("housekeeping_section_plans", plan._id, { absences: pruneAbsences(absences, plan.sections.length) });
    return null;
  },
});

export type ZoneLog = { zone: string; completedByName: string; completedAt: string };

/** Common-area zones finished on a day. */
export const zoneDay = query({
  args: { locationId: v.id("locations"), date: v.string() },
  handler: async (ctx, args): Promise<ZoneLog[]> => {
    const user = await getCurrentUser(ctx);
    if (!user || !user.role) return [];
    checkDate(args.date);
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return [];
    const logs = await ctx.db
      .query("housekeeping_zone_logs")
      .withIndex("by_location_and_date", (q) => q.eq("locationId", locationId).eq("date", args.date))
      .take(MAX_ZONE_LOGS);
    const staffIds = [...new Set(logs.map((l) => l.completedBy))];
    const staff = await Promise.all(staffIds.map((id) => ctx.db.get("users", id)));
    const names = new Map(staff.flatMap((s) => (s ? [[s._id, s.name ?? s.email ?? "Staff"] as const] : [])));
    return logs.map((l) => ({ zone: l.zone, completedByName: names.get(l.completedBy) ?? "Staff", completedAt: l.completedAt }));
  },
});

/** Check a common-area zone off for the day, or undo it. */
export const markZone = mutation({
  args: { locationId: v.id("locations"), date: v.string(), zone: v.string(), done: v.boolean() },
  handler: async (ctx, args): Promise<null> => {
    const user = await requireStaff(ctx);
    checkDate(args.date);
    const locationId = await requireLocation(ctx, user, args.locationId);
    const zone = args.zone.trim();
    const plan = await ctx.db.query("housekeeping_section_plans").withIndex("by_location", (q) => q.eq("locationId", locationId)).first();
    if (!plan?.zones.some((z) => z.name === zone)) throw new ConvexError({ message: "That zone isn't in the plan", code: "NOT_FOUND" });

    const logs = await ctx.db
      .query("housekeeping_zone_logs")
      .withIndex("by_location_and_date", (q) => q.eq("locationId", locationId).eq("date", args.date))
      .take(MAX_ZONE_LOGS);
    const existing = logs.find((l) => l.zone === zone);
    if (args.done && !existing) {
      await ctx.db.insert("housekeeping_zone_logs", { locationId, date: args.date, zone, completedBy: user._id, completedAt: new Date().toISOString() });
    } else if (!args.done && existing) {
      await ctx.db.delete("housekeeping_zone_logs", existing._id);
    }
    return null;
  },
});
