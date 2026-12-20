import { stableToken } from "./authIdentity";
import { query, mutation } from "./residentServer";
import { v, ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import { appointmentTypeValidator } from "./outsideVisitLogic.ts";

async function requireAuth(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  const user = await ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
    .unique();
  if (!user) throw new ConvexError({ message: "User not found", code: "NOT_FOUND" });
  return user;
}

// List appointments within a date range
export const listByRange = query({
  args: {
    startTime: v.string(),
    endTime: v.string(),
  },
  handler: async (ctx, args) => {
    await requireAuth(ctx);
    const appts = await ctx.db
      .query("appointments")
      .withIndex("by_start", (q) =>
        q.gte("startTime", args.startTime).lt("startTime", args.endTime),
      )
      .order("asc")
      .collect();

    // Enrich with lead info
    return Promise.all(
      appts.map(async (a) => {
        const lead = a.leadId ? await ctx.db.get(a.leadId) : null;
        const assignedUser = a.assignedTo ? await ctx.db.get(a.assignedTo) : null;
        return {
          ...a,
          leadName: lead ? `${lead.firstName} ${lead.lastName}` : null,
          assignedToName: assignedUser?.name ?? null,
        };
      }),
    );
  },
});

// List appointments for a specific lead
export const listByLead = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    await requireAuth(ctx);
    const appts = await ctx.db
      .query("appointments")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .order("asc")
      .collect();
    return Promise.all(
      appts.map(async (a) => {
        const assignedUser = a.assignedTo ? await ctx.db.get(a.assignedTo) : null;
        return { ...a, assignedToName: assignedUser?.name ?? null };
      }),
    );
  },
});

export const create = mutation({
  args: {
    leadId: v.optional(v.id("leads")),
    title: v.string(),
    type: appointmentTypeValidator,
    startTime: v.string(),
    endTime: v.string(),
    allDay: v.optional(v.boolean()),
    location: v.optional(v.string()),
    notes: v.optional(v.string()),
    assignedTo: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    return await ctx.db.insert("appointments", {
      ...args,
      status: "scheduled",
      createdBy: user._id,
    });
  },
});

export const update = mutation({
  args: {
    id: v.id("appointments"),
    title: v.optional(v.string()),
    type: v.optional(appointmentTypeValidator),
    startTime: v.optional(v.string()),
    endTime: v.optional(v.string()),
    allDay: v.optional(v.boolean()),
    location: v.optional(v.string()),
    notes: v.optional(v.string()),
    assignedTo: v.optional(v.id("users")),
    status: v.optional(
      v.union(
        v.literal("scheduled"),
        v.literal("completed"),
        v.literal("cancelled"),
        v.literal("no_show"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    await requireAuth(ctx);
    const { id, ...fields } = args;
    const appt = await ctx.db.get(id);
    if (!appt) throw new ConvexError({ message: "Appointment not found", code: "NOT_FOUND" });
    await ctx.db.patch(id, fields);
  },
});

export const remove = mutation({
  args: { id: v.id("appointments") },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    const appt = await ctx.db.get(args.id);
    if (!appt) throw new ConvexError({ message: "Appointment not found", code: "NOT_FOUND" });
    // Only creator or admin can delete
    if (appt.createdBy !== user._id && user.role !== "admin") {
      throw new ConvexError({ message: "Permission denied", code: "FORBIDDEN" });
    }
    await ctx.db.delete(args.id);
  },
});

// Get upcoming appointments (next 7 days) for dashboard widget
export const upcoming = query({
  args: {},
  handler: async (ctx) => {
    await requireAuth(ctx);
    const now = new Date().toISOString();
    const week = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const appts = await ctx.db
      .query("appointments")
      .withIndex("by_start", (q) => q.gte("startTime", now).lt("startTime", week))
      .order("asc")
      .take(20);
    return Promise.all(
      appts.map(async (a) => {
        const lead = a.leadId ? await ctx.db.get(a.leadId) : null;
        const assignedUser = a.assignedTo ? await ctx.db.get(a.assignedTo) : null;
        return {
          ...a,
          leadName: lead ? `${lead.firstName} ${lead.lastName}` : null,
          assignedToName: assignedUser?.name ?? null,
        };
      }),
    );
  },
});
