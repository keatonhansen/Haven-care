import { stableToken } from "./authIdentity";
import { v } from "convex/values";
import { query, mutation } from "./residentServer";
import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";

async function getUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
    .unique();
}

export const getForLead = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return null;
    return ctx.db
      .query("onboarding_checklists")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .unique();
  },
});

export const upsert = mutation({
  args: {
    leadId: v.id("leads"),
    // Room Setup
    roomAssigned: v.optional(v.boolean()),
    roomInspected: v.optional(v.boolean()),
    internetSetup: v.optional(v.boolean()),
    tvMountDone: v.optional(v.boolean()),
    phoneMountDone: v.optional(v.boolean()),
    roomKeyProvided: v.optional(v.boolean()),
    roomSetupNotes: v.optional(v.string()),
    // Dept Intros
    nursingBriefed: v.optional(v.boolean()),
    cnaBriefed: v.optional(v.boolean()),
    diningBriefed: v.optional(v.boolean()),
    activitiesBriefed: v.optional(v.boolean()),
    housekeepingBriefed: v.optional(v.boolean()),
    driverBriefed: v.optional(v.boolean()),
    medTechBriefed: v.optional(v.boolean()),
    deptIntroNotes: v.optional(v.string()),
    // Follow-ups
    day1Checkin: v.optional(v.boolean()),
    day1Notes: v.optional(v.string()),
    day3Checkin: v.optional(v.boolean()),
    day3Notes: v.optional(v.string()),
    day7Checkin: v.optional(v.boolean()),
    day7Notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });

    const { leadId, ...fields } = args;
    const existing = await ctx.db
      .query("onboarding_checklists")
      .withIndex("by_lead", (q) => q.eq("leadId", leadId))
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, { ...fields, updatedBy: user._id });
      return existing._id;
    } else {
      return ctx.db.insert("onboarding_checklists", {
        leadId,
        ...fields,
        updatedBy: user._id,
      });
    }
  },
});

export const markComplete = mutation({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });

    const existing = await ctx.db
      .query("onboarding_checklists")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .unique();

    const now = new Date().toISOString();
    if (existing) {
      await ctx.db.patch(existing._id, { completedAt: now, updatedBy: user._id });
    } else {
      await ctx.db.insert("onboarding_checklists", {
        leadId: args.leadId,
        completedAt: now,
        updatedBy: user._id,
      });
    }
  },
});

// Overview query: return all move-in residents with their onboarding progress
export const overview = query({
  args: {},
  handler: async (ctx): Promise<{ lead: Doc<"leads">; checklist: Doc<"onboarding_checklists"> | null; progress: number }[]> => {
    const user = await getUser(ctx);
    if (!user) return [];

    const movedIn = await ctx.db
      .query("leads")
      .withIndex("by_stage", (q) => q.eq("stage", "moved_in"))
      .collect();

    return Promise.all(
      movedIn.map(async (lead) => {
        const checklist = await ctx.db
          .query("onboarding_checklists")
          .withIndex("by_lead", (q) => q.eq("leadId", lead._id))
          .unique();
        const progress = computeProgress(checklist);
        return { lead, checklist: checklist ?? null, progress };
      })
    );
  },
});

// Compute overall progress 0–100 from a checklist doc
function computeProgress(c: Doc<"onboarding_checklists"> | null | undefined): number {
  if (!c) return 0;
  const boolFields: (keyof Doc<"onboarding_checklists">)[] = [
    "roomAssigned", "roomInspected", "internetSetup", "tvMountDone",
    "phoneMountDone", "roomKeyProvided",
    "nursingBriefed", "cnaBriefed", "diningBriefed", "activitiesBriefed",
    "housekeepingBriefed", "driverBriefed", "medTechBriefed",
    "day1Checkin", "day3Checkin", "day7Checkin",
  ];
  const done = boolFields.filter((f) => c[f] === true).length;
  return Math.round((done / boolFields.length) * 100);
}
