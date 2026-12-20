import { stableToken } from "./authIdentity";
import { mutation, query } from "./residentServer";
import { v } from "convex/values";
import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Id, Doc } from "./_generated/dataModel";

// ─── Auth helper ──────────────────────────────────────────────────────────────

async function requireUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  const user = await ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
    .unique();
  if (!user) throw new ConvexError({ message: "User not found", code: "NOT_FOUND" });
  return user;
}

// ─── Category validator ───────────────────────────────────────────────────────

const categoryValidator = v.union(
  v.literal("mobility"),
  v.literal("nutrition"),
  v.literal("cognitive"),
  v.literal("social"),
  v.literal("safety"),
  v.literal("personal_care"),
  v.literal("pain"),
  v.literal("other"),
);

// ─── Create a care plan ───────────────────────────────────────────────────────

export const createPlan = mutation({
  args: {
    leadId: v.id("leads"),
    category: categoryValidator,
    goal: v.string(),
    reviewDate: v.optional(v.string()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    return await ctx.db.insert("care_plans", {
      leadId: args.leadId,
      category: args.category,
      goal: args.goal,
      status: "active",
      reviewDate: args.reviewDate,
      notes: args.notes,
      createdBy: user._id,
    });
  },
});

// ─── Update a care plan ───────────────────────────────────────────────────────

export const updatePlan = mutation({
  args: {
    id: v.id("care_plans"),
    category: v.optional(categoryValidator),
    goal: v.optional(v.string()),
    status: v.optional(v.union(v.literal("active"), v.literal("met"), v.literal("discontinued"))),
    reviewDate: v.optional(v.string()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const { id, ...fields } = args;
    await ctx.db.patch(id, { ...fields, updatedBy: user._id });
  },
});

// ─── Delete a care plan (and its interventions) ───────────────────────────────

export const deletePlan = mutation({
  args: { id: v.id("care_plans") },
  handler: async (ctx, args) => {
    await requireUser(ctx);
    // Delete all interventions first
    const interventions = await ctx.db
      .query("care_plan_interventions")
      .withIndex("by_plan", (q) => q.eq("planId", args.id))
      .collect();
    for (const i of interventions) {
      await ctx.db.delete(i._id);
    }
    await ctx.db.delete(args.id);
  },
});

// ─── List plans for a resident ────────────────────────────────────────────────

export const listForLead = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args): Promise<Doc<"care_plans">[]> => {
    await requireUser(ctx);
    return await ctx.db
      .query("care_plans")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .order("desc")
      .collect();
  },
});

// ─── List active plans summary (for resident overview) ───────────────────────

export const activeSummary = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args): Promise<{ total: number; categories: string[] }> => {
    await requireUser(ctx);
    const plans = await ctx.db
      .query("care_plans")
      .withIndex("by_lead_and_status", (q) =>
        q.eq("leadId", args.leadId).eq("status", "active")
      )
      .collect();
    return {
      total: plans.length,
      categories: plans.map((p) => p.category),
    };
  },
});

// ─── Add an intervention ──────────────────────────────────────────────────────

export const addIntervention = mutation({
  args: {
    planId: v.id("care_plans"),
    leadId: v.id("leads"),
    description: v.string(),
    frequency: v.optional(v.string()),
    assignedRole: v.optional(v.string()),
    order: v.number(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    return await ctx.db.insert("care_plan_interventions", {
      planId: args.planId,
      leadId: args.leadId,
      description: args.description,
      frequency: args.frequency,
      assignedRole: args.assignedRole,
      isCompleted: false,
      order: args.order,
      createdBy: user._id,
    });
  },
});

// ─── Update an intervention ───────────────────────────────────────────────────

export const updateIntervention = mutation({
  args: {
    id: v.id("care_plan_interventions"),
    description: v.optional(v.string()),
    frequency: v.optional(v.string()),
    assignedRole: v.optional(v.string()),
    order: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireUser(ctx);
    const { id, ...fields } = args;
    await ctx.db.patch(id, fields);
  },
});

// ─── Toggle intervention completion ──────────────────────────────────────────

export const toggleIntervention = mutation({
  args: { id: v.id("care_plan_interventions") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const intervention = await ctx.db.get(args.id);
    if (!intervention) throw new ConvexError({ message: "Intervention not found", code: "NOT_FOUND" });
    const nowDone = !intervention.isCompleted;
    await ctx.db.patch(args.id, {
      isCompleted: nowDone,
      completedAt: nowDone ? new Date().toISOString() : undefined,
      completedBy: nowDone ? user._id : undefined,
    });
  },
});

// ─── Delete an intervention ───────────────────────────────────────────────────

export const deleteIntervention = mutation({
  args: { id: v.id("care_plan_interventions") },
  handler: async (ctx, args) => {
    await requireUser(ctx);
    await ctx.db.delete(args.id);
  },
});

// ─── List interventions for a plan ───────────────────────────────────────────

export const listInterventions = query({
  args: { planId: v.id("care_plans") },
  handler: async (ctx, args): Promise<Doc<"care_plan_interventions">[]> => {
    await requireUser(ctx);
    return await ctx.db
      .query("care_plan_interventions")
      .withIndex("by_plan", (q) => q.eq("planId", args.planId))
      .collect();
  },
});
