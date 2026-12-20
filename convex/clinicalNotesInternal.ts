import { v } from "convex/values";
import { internalMutation } from "./_generated/server";

// Internal mutation called from the "use node" AI action — cannot live in that file
export const createNoteInternal = internalMutation({
  args: {
    leadId: v.id("leads"),
    aiGeneratedNote: v.string(),
    finalNote: v.string(),
    carePlanSuggestions: v.optional(v.string()),
    dataRangeStart: v.string(),
    dataRangeEnd: v.string(),
    includedAssessments: v.boolean(),
    includedIncidents: v.boolean(),
    includedActivities: v.boolean(),
    generatedByToken: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", args.generatedByToken))
      .unique();
    if (!user) throw new Error("User not found");

    const { generatedByToken: _token, ...rest } = args;
    return await ctx.db.insert("clinical_notes", {
      ...rest,
      generatedBy: user._id,
    });
  },
});
