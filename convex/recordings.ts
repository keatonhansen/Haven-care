import { mutation, query, internalQuery, internalMutation } from "./_generated/server";
import { v } from "convex/values";
import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";

async function getUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
    .unique();
}

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    return ctx.storage.generateUploadUrl();
  },
});

export const create = mutation({
  args: {
    leadId: v.id("leads"),
    label: v.string(),
    storageId: v.id("_storage"),
    fileName: v.string(),
    durationSeconds: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    return ctx.db.insert("recordings", {
      ...args,
      createdBy: user._id,
    });
  },
});

export const listForLead = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return [];
    return ctx.db
      .query("recordings")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .order("desc")
      .collect();
  },
});

// Internal query used by the AI action
export const getById = internalQuery({
  args: { id: v.id("recordings") },
  handler: async (ctx, args) => {
    return ctx.db.get(args.id);
  },
});

// Internal mutation to save transcript + extracted fields
export const saveTranscript = internalMutation({
  args: {
    id: v.id("recordings"),
    transcript: v.string(),
    extractedFields: v.string(),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.id, {
      transcript: args.transcript,
      extractedFields: args.extractedFields,
      transcribedAt: new Date().toISOString(),
    });
  },
});

export const remove = mutation({
  args: { id: v.id("recordings") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const rec = await ctx.db.get(args.id);
    if (!rec) return;
    await ctx.storage.delete(rec.storageId);
    await ctx.db.delete(args.id);
  },
});
