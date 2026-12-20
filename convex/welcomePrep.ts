import { stableToken } from "./authIdentity";
import { mutation, query } from "./residentServer";
import { v } from "convex/values";
import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";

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
      .query("welcome_prep")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .unique();
  },
});

export const upsert = mutation({
  args: {
    leadId: v.id("leads"),
    chalkNameConfirmed: v.optional(v.boolean()),
    shirtReady: v.optional(v.boolean()),
    basketSnacks: v.optional(v.boolean()),
    basketToiletries: v.optional(v.boolean()),
    basketCard: v.optional(v.boolean()),
    basketFlowers: v.optional(v.boolean()),
    basketCustomItem: v.optional(v.string()),
    basketCustomDone: v.optional(v.boolean()),
    folderResidentHandbook: v.optional(v.boolean()),
    folderEmergencyContacts: v.optional(v.boolean()),
    folderActivitiesCalendar: v.optional(v.boolean()),
    folderDiningMenu: v.optional(v.boolean()),
    folderWifiInfo: v.optional(v.boolean()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });

    const { leadId, ...fields } = args;
    const existing = await ctx.db
      .query("welcome_prep")
      .withIndex("by_lead", (q) => q.eq("leadId", leadId))
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, { ...fields, updatedBy: user._id });
      return existing._id;
    }

    return ctx.db.insert("welcome_prep", { leadId, ...fields, updatedBy: user._id });
  },
});

// List recent/upcoming move-ins with their welcome_prep for the Front Desk page
export const listMoveIns = query({
  args: {},
  handler: async (ctx) => {
    const user = await getUser(ctx);
    if (!user) return [];

    const residents = await ctx.db
      .query("leads")
      .withIndex("by_stage", (q) => q.eq("stage", "moved_in"))
      .order("desc")
      .take(30);

    return Promise.all(
      residents.map(async (r) => {
        const prep = await ctx.db
          .query("welcome_prep")
          .withIndex("by_lead", (q) => q.eq("leadId", r._id))
          .unique();
        return { resident: r, prep };
      }),
    );
  },
});
