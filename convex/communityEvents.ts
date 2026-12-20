import { stableToken } from "./authIdentity";
import { v, ConvexError } from "convex/values";
import { opsQuery as query, opsMutation as mutation } from "./residentServer";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel.d.ts";

// ─── Auth helpers ─────────────────────────────────────────────────────────────

async function requireStaff(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  const user = await ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
    .unique();
  if (!user) throw new ConvexError({ message: "User not found", code: "NOT_FOUND" });
  return user;
}

// ─── Event CRUD ───────────────────────────────────────────────────────────────

export const listByRange = query({
  args: { startTime: v.string(), endTime: v.string() },
  handler: async (ctx, args) => {
    await requireStaff(ctx);
    return await ctx.db
      .query("community_events")
      .withIndex("by_start", (q) =>
        q.gte("startTime", args.startTime).lte("startTime", args.endTime)
      )
      .order("asc")
      .collect();
  },
});

export const listUpcoming = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireStaff(ctx);
    const now = new Date().toISOString();
    return await ctx.db
      .query("community_events")
      .withIndex("by_start", (q) => q.gte("startTime", now))
      .order("asc")
      .take(args.limit ?? 20);
  },
});

export const get = query({
  args: { id: v.id("community_events") },
  handler: async (ctx, args) => {
    await requireStaff(ctx);
    return await ctx.db.get(args.id);
  },
});

export const create = mutation({
  args: {
    title: v.string(),
    description: v.optional(v.string()),
    eventType: v.union(
      v.literal("activity"), v.literal("outing"), v.literal("entertainment"),
      v.literal("therapy"), v.literal("exercise"), v.literal("dining"),
      v.literal("social"), v.literal("educational"), v.literal("other"),
    ),
    startTime: v.string(),
    endTime: v.string(),
    location: v.optional(v.string()),
    maxCapacity: v.optional(v.number()),
    isRecurring: v.optional(v.boolean()),
    recurrenceRule: v.optional(v.string()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireStaff(ctx);
    return await ctx.db.insert("community_events", { ...args, createdBy: user._id });
  },
});

export const update = mutation({
  args: {
    id: v.id("community_events"),
    title: v.optional(v.string()),
    description: v.optional(v.string()),
    eventType: v.optional(v.union(
      v.literal("activity"), v.literal("outing"), v.literal("entertainment"),
      v.literal("therapy"), v.literal("exercise"), v.literal("dining"),
      v.literal("social"), v.literal("educational"), v.literal("other"),
    )),
    startTime: v.optional(v.string()),
    endTime: v.optional(v.string()),
    location: v.optional(v.string()),
    maxCapacity: v.optional(v.number()),
    isRecurring: v.optional(v.boolean()),
    recurrenceRule: v.optional(v.string()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireStaff(ctx);
    const { id, ...fields } = args;
    await ctx.db.patch(id, { ...fields, updatedBy: user._id });
  },
});

export const cancel = mutation({
  args: { id: v.id("community_events") },
  handler: async (ctx, args) => {
    await requireStaff(ctx);
    await ctx.db.patch(args.id, { cancelledAt: new Date().toISOString() });
  },
});

export const remove = mutation({
  args: { id: v.id("community_events") },
  handler: async (ctx, args) => {
    await requireStaff(ctx);
    // Remove all enrollments first
    const enrollments = await ctx.db
      .query("event_enrollments")
      .withIndex("by_event", (q) => q.eq("eventId", args.id))
      .collect();
    for (const e of enrollments) await ctx.db.delete(e._id);
    await ctx.db.delete(args.id);
  },
});

// ─── Enrollment ───────────────────────────────────────────────────────────────

export const getEnrollments = query({
  args: { eventId: v.id("community_events") },
  handler: async (ctx, args): Promise<{
    enrollment: { _id: Id<"event_enrollments">; status: "enrolled" | "attended" | "absent" | "cancelled"; notes?: string };
    resident: { _id: Id<"leads">; firstName: string; lastName: string; unitNumber?: string } | null;
  }[]> => {
    await requireStaff(ctx);
    const enrollments = await ctx.db
      .query("event_enrollments")
      .withIndex("by_event", (q) => q.eq("eventId", args.eventId))
      .collect();
    return await Promise.all(
      enrollments.map(async (e) => {
        const resident = await ctx.db.get(e.leadId);
        return {
          enrollment: { _id: e._id, status: e.status, notes: e.notes },
          resident: resident
            ? { _id: resident._id, firstName: resident.firstName, lastName: resident.lastName, unitNumber: resident.unitNumber }
            : null,
        };
      })
    );
  },
});

export const getResidentEnrollments = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    await requireStaff(ctx);
    const enrollments = await ctx.db
      .query("event_enrollments")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .collect();
    return await Promise.all(
      enrollments.map(async (e) => {
        const event = await ctx.db.get(e.eventId);
        return { enrollment: e, event };
      })
    );
  },
});

export const enroll = mutation({
  args: {
    eventId: v.id("community_events"),
    leadId: v.id("leads"),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireStaff(ctx);
    // Check for duplicate
    const existing = await ctx.db
      .query("event_enrollments")
      .withIndex("by_event_and_lead", (q) => q.eq("eventId", args.eventId).eq("leadId", args.leadId))
      .first();
    if (existing && existing.status !== "cancelled") {
      throw new ConvexError({ message: "Resident already enrolled", code: "CONFLICT" });
    }
    if (existing) {
      await ctx.db.patch(existing._id, { status: "enrolled", notes: args.notes, updatedBy: user._id });
      return existing._id;
    }
    return await ctx.db.insert("event_enrollments", {
      eventId: args.eventId,
      leadId: args.leadId,
      status: "enrolled",
      notes: args.notes,
      enrolledBy: user._id,
    });
  },
});

export const updateEnrollment = mutation({
  args: {
    id: v.id("event_enrollments"),
    status: v.union(
      v.literal("enrolled"), v.literal("attended"),
      v.literal("absent"), v.literal("cancelled"),
    ),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireStaff(ctx);
    await ctx.db.patch(args.id, { status: args.status, notes: args.notes, updatedBy: user._id });
  },
});

export const unenroll = mutation({
  args: { id: v.id("event_enrollments") },
  handler: async (ctx, args) => {
    const user = await requireStaff(ctx);
    await ctx.db.patch(args.id, { status: "cancelled", updatedBy: user._id });
  },
});

// ─── Stats ────────────────────────────────────────────────────────────────────

export const monthStats = query({
  args: { year: v.number(), month: v.number() },
  handler: async (ctx, args): Promise<{ totalEvents: number; totalEnrollments: number; attendanceRate: number }> => {
    await requireStaff(ctx);
    const start = new Date(args.year, args.month - 1, 1).toISOString();
    const end = new Date(args.year, args.month, 0, 23, 59, 59).toISOString();
    const events = await ctx.db
      .query("community_events")
      .withIndex("by_start", (q) => q.gte("startTime", start).lte("startTime", end))
      .collect();
    if (events.length === 0) return { totalEvents: 0, totalEnrollments: 0, attendanceRate: 0 };
    const eventIds = new Set(events.map((e) => e._id));
    const allEnrollments = await ctx.db.query("event_enrollments").collect();
    const relevant = allEnrollments.filter((e) => eventIds.has(e.eventId));
    const attended = relevant.filter((e) => e.status === "attended").length;
    const enrolled = relevant.filter((e) => e.status !== "cancelled").length;
    return {
      totalEvents: events.length,
      totalEnrollments: enrolled,
      attendanceRate: enrolled > 0 ? Math.round((attended / enrolled) * 100) : 0,
    };
  },
});
