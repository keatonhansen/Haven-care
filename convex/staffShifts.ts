import { query, mutation, type MutationCtx } from "./_generated/server";
import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { getCurrentUser, isCorporate } from "./locationScope.ts";
import { enforceDacsGate } from "./dacsGate.ts";

// Helper to get caller and assert admin/corporate
async function requireAdmin(ctx: MutationCtx) {
  const caller = await getCurrentUser(ctx);
  if (!caller) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  if (caller.role !== "admin" && caller.role !== "corporate") {
    throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
  }
  return caller;
}

// Compute the 7 dates for a week starting on weekStart ("YYYY-MM-DD")
function weekDates(weekStart: string): string[] {
  const start = new Date(weekStart + "T00:00:00Z");
  const dates: string[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + i);
    dates.push(d.toISOString().slice(0, 10));
  }
  return dates;
}

// List all shifts for a given week (Mon–Sun). Scoped to the caller's own location
// (via the staff member's assigned location); corporate sees every location, or one
// if locationId is provided.
export const listByWeek = query({
  args: { weekStart: v.string(), locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return [];

    const dates = weekDates(args.weekStart);
    const shiftsByDate = await Promise.all(
      dates.map((date) =>
        ctx.db.query("staff_shifts").withIndex("by_date", (q) => q.eq("date", date)).collect()
      )
    );
    const shifts = shiftsByDate.flat();

    // Corporate: optionally filter to one location, otherwise show all
    const effectiveLocationId = isCorporate(user) ? args.locationId : user.locationId;
    if (!effectiveLocationId) {
      return isCorporate(user) ? shifts : [];
    }

    const userIds = [...new Set(shifts.map((s) => s.userId))];
    const staffLocationMap = new Map<string, string | undefined>();
    for (const id of userIds) {
      const staffMember = await ctx.db.get(id);
      staffLocationMap.set(id, staffMember?.locationId);
    }
    return shifts.filter((s) => staffLocationMap.get(s.userId) === effectiveLocationId);
  },
});

// List shifts for the current user in a given week
export const myShiftsForWeek = query({
  args: { weekStart: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return [];

    const dates = weekDates(args.weekStart);
    const shifts = await Promise.all(
      dates.map((date) =>
        ctx.db
          .query("staff_shifts")
          .withIndex("by_user_and_date", (q) => q.eq("userId", user._id).eq("date", date))
          .collect()
      )
    );
    return shifts.flat();
  },
});

export const create = mutation({
  args: {
    userId: v.id("users"),
    date: v.string(),
    startTime: v.string(),
    endTime: v.string(),
    role: v.optional(v.string()),
    notes: v.optional(v.string()),
    secureUnit: v.optional(v.boolean()),
    // Supervised Onboarding Override for staff whose DACS isn't cleared yet (admin only)
    overrideReason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const caller = await requireAdmin(ctx);
    const staffMember = await ctx.db.get(args.userId);
    if (!staffMember) throw new ConvexError({ message: "Staff member not found", code: "NOT_FOUND" });
    // Location admins can only schedule staff at their own location; corporate can schedule anyone.
    if (!isCorporate(caller) && staffMember.locationId !== caller.locationId) {
      throw new ConvexError({ message: "Not authorized for this location", code: "FORBIDDEN" });
    }
    const { overrideReason, ...fields } = args;
    const supervisedOverride = await enforceDacsGate(ctx, {
      caller, staff: staffMember, onDate: args.date, overrideReason, resourceType: "shift",
      context: `shift on ${args.date} ${args.startTime}–${args.endTime}`,
    });
    return await ctx.db.insert("staff_shifts", {
      ...fields,
      supervisedOverride,
      createdBy: caller._id,
    });
  },
});

export const update = mutation({
  args: {
    shiftId: v.id("staff_shifts"),
    userId: v.optional(v.id("users")),
    date: v.optional(v.string()),
    startTime: v.optional(v.string()),
    endTime: v.optional(v.string()),
    role: v.optional(v.string()),
    notes: v.optional(v.string()),
    secureUnit: v.optional(v.boolean()),
    overrideReason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const caller = await requireAdmin(ctx);
    const existing = await ctx.db.get(args.shiftId);
    if (!existing) throw new ConvexError({ message: "Shift not found", code: "NOT_FOUND" });
    const staffMember = await ctx.db.get(args.userId ?? existing.userId);
    if (!staffMember) throw new ConvexError({ message: "Staff member not found", code: "NOT_FOUND" });
    if (!isCorporate(caller) && staffMember.locationId !== caller.locationId) {
      throw new ConvexError({ message: "Not authorized for this location", code: "FORBIDDEN" });
    }
    const { shiftId, overrideReason, ...updates } = args;
    const date = args.date ?? existing.date;
    // An override stays with its person and day; anything else is checked again
    const keepsOverride = !!existing.supervisedOverride && staffMember._id === existing.userId && date === existing.date && overrideReason === undefined;
    const supervisedOverride = keepsOverride ? existing.supervisedOverride : await enforceDacsGate(ctx, {
      caller, staff: staffMember, onDate: date, overrideReason, resourceType: "shift", resourceId: shiftId,
      context: `shift on ${date} ${args.startTime ?? existing.startTime}–${args.endTime ?? existing.endTime}`,
    });
    await ctx.db.patch(shiftId, { ...updates, supervisedOverride });
  },
});

export const remove = mutation({
  args: { shiftId: v.id("staff_shifts") },
  handler: async (ctx, args) => {
    const caller = await requireAdmin(ctx);
    const existing = await ctx.db.get(args.shiftId);
    if (!existing) throw new ConvexError({ message: "Shift not found", code: "NOT_FOUND" });
    if (!isCorporate(caller)) {
      const staffMember = await ctx.db.get(existing.userId);
      if (!staffMember || staffMember.locationId !== caller.locationId) {
        throw new ConvexError({ message: "Not authorized for this location", code: "FORBIDDEN" });
      }
    }
    await ctx.db.delete(args.shiftId);
  },
});
