import { mutation, query, internalQuery, internalMutation } from "./_generated/server";
import { v } from "convex/values";
import { requireResident, requireStaffWithSession, residentFor, staffWithSession } from "./residentAccess.ts";

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireStaffWithSession(ctx);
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
    const user = await requireStaffWithSession(ctx);
    await requireResident(ctx, user, args.leadId);
    return ctx.db.insert("recordings", {
      ...args,
      createdBy: user._id,
    });
  },
});

export const listForLead = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await staffWithSession(ctx);
    if (!user || !(await residentFor(ctx, user, args.leadId))) return [];
    return ctx.db
      .query("recordings")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .order("desc")
      .collect();
  },
});

// The recording, only if the caller (identity passed through from the AI action) may open its resident
export const getForCaller = internalQuery({
  args: { id: v.id("recordings") },
  handler: async (ctx, args) => {
    const user = await staffWithSession(ctx);
    if (!user) return null;
    const rec = await ctx.db.get(args.id);
    if (!rec || !(await residentFor(ctx, user, rec.leadId))) return null;
    return rec;
  },
});

// Internal query (no caller check): server-side use only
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
    const user = await requireStaffWithSession(ctx);
    const rec = await ctx.db.get(args.id);
    if (!rec) return;
    await requireResident(ctx, user, rec.leadId);
    await ctx.storage.delete(rec.storageId);
    await ctx.db.delete(args.id);
  },
});
