import { stableToken } from "./authIdentity";
import { v } from "convex/values";
import { mutation, query } from "./residentServer";
import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel.d.ts";
import { can } from "./permissionGuard.ts";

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

function canAccessAssessments(ctx: QueryCtx | MutationCtx, user: Doc<"users">): Promise<boolean> {
  return can(ctx, user, "assessments", "edit");
}

export const listForLead = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    if (!(await canAccessAssessments(ctx, user))) {
      return [];
    }
    const assessments = await ctx.db
      .query("assessments")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .order("desc")
      .collect();

    return Promise.all(
      assessments.map(async (a) => {
        const assignee = a.assignedTo ? await ctx.db.get(a.assignedTo) : null;
        const creator = await ctx.db.get(a.createdBy);
        return {
          ...a,
          assigneeName: assignee?.name ?? null,
          creatorName: creator?.name ?? null,
        };
      }),
    );
  },
});

export const listAll = query({
  args: {
    status: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    if (!(await canAccessAssessments(ctx, user))) return [];

    const all = await ctx.db.query("assessments").order("desc").collect();
    const filtered = args.status ? all.filter((a) => a.status === args.status) : all;

    return Promise.all(
      filtered.map(async (a) => {
        const lead = await ctx.db.get(a.leadId);
        const assignee = a.assignedTo ? await ctx.db.get(a.assignedTo) : null;
        return {
          ...a,
          residentName: lead ? `${lead.firstName} ${lead.lastName}` : "Unknown",
          assigneeName: assignee?.name ?? null,
        };
      }),
    );
  },
});

export const listNursingStaff = query({
  args: {},
  handler: async (ctx) => {
    await requireAuth(ctx);
    const users = await ctx.db.query("users").collect();
    const allowed = await Promise.all(users.map((u) => canAccessAssessments(ctx, u)));
    return users
      .filter((_, i) => allowed[i])
      .map((u) => ({ _id: u._id, name: u.name ?? "Unnamed", role: u.role }));
  },
});

const assessmentArgs = {
  leadId: v.id("leads"),
  assessmentType: v.union(
    v.literal("adl"),
    v.literal("fall_risk"),
    v.literal("cognitive"),
    v.literal("pain"),
    v.literal("nutrition"),
    v.literal("general"),
  ),
  status: v.union(v.literal("pending"), v.literal("in_progress"), v.literal("completed")),
  assignedTo: v.optional(v.id("users")),
  scheduledDate: v.optional(v.string()),
  completedDate: v.optional(v.string()),
  adlBathing: v.optional(v.number()),
  adlDressing: v.optional(v.number()),
  adlToileting: v.optional(v.number()),
  adlTransferring: v.optional(v.number()),
  adlContinence: v.optional(v.number()),
  adlFeeding: v.optional(v.number()),
  fallRiskScore: v.optional(v.number()),
  fallRiskLevel: v.optional(v.union(v.literal("low"), v.literal("moderate"), v.literal("high"))),
  fallHistoryPrior: v.optional(v.boolean()),
  fallAidsUsed: v.optional(v.string()),
  cognitiveScore: v.optional(v.number()),
  cognitiveLevel: v.optional(
    v.union(v.literal("normal"), v.literal("mild"), v.literal("moderate"), v.literal("severe")),
  ),
  painScore: v.optional(v.number()),
  painLocation: v.optional(v.string()),
  painFrequency: v.optional(v.string()),
  nutritionWeight: v.optional(v.number()),
  nutritionBmi: v.optional(v.number()),
  nutritionRisk: v.optional(v.union(v.literal("low"), v.literal("medium"), v.literal("high"))),
  notes: v.optional(v.string()),
  recommendations: v.optional(v.string()),
};

export const create = mutation({
  args: assessmentArgs,
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    if (!(await canAccessAssessments(ctx, user))) {
      throw new ConvexError({ message: "Not authorized", code: "FORBIDDEN" });
    }
    return await ctx.db.insert("assessments", { ...args, createdBy: user._id });
  },
});

export const update = mutation({
  args: { id: v.id("assessments"), ...assessmentArgs },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    if (!(await canAccessAssessments(ctx, user))) {
      throw new ConvexError({ message: "Not authorized", code: "FORBIDDEN" });
    }
    const { id, ...fields } = args;
    await ctx.db.patch(id, { ...fields, updatedBy: user._id });
  },
});

export const remove = mutation({
  args: { id: v.id("assessments") },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    if (!(await canAccessAssessments(ctx, user))) {
      throw new ConvexError({ message: "Not authorized", code: "FORBIDDEN" });
    }
    await ctx.db.delete(args.id);
  },
});
