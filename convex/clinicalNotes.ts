import { stableToken } from "./authIdentity";
import { v } from "convex/values";
import { internalQuery } from "./_generated/server";
import { query, mutation } from "./residentServer";
import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel.d.ts";
import { can } from "./permissionGuard.ts";

// ── Auth helper ───────────────────────────────────────────────────────────────

async function requireClinicalUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });

  const user = await ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
    .unique();
  if (!user) throw new ConvexError({ message: "User not found", code: "NOT_FOUND" });

  if (!(await can(ctx, user, "clinical_notes", "edit"))) {
    throw new ConvexError({ message: "Access restricted to clinical staff", code: "FORBIDDEN" });
  }
  return user;
}

// ── Queries ───────────────────────────────────────────────────────────────────

export const listByLead = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    await requireClinicalUser(ctx);
    const notes = await ctx.db
      .query("clinical_notes")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .order("desc")
      .take(20);

    // Enrich with staff name
    return await Promise.all(
      notes.map(async (note) => {
        const generatedBy = await ctx.db.get(note.generatedBy);
        const savedBy = note.savedBy ? await ctx.db.get(note.savedBy) : null;
        const source = note.sourceImportId ? await ctx.db.get(note.sourceImportId) : null;
        return {
          ...note,
          generatedByName: generatedBy?.name ?? "Staff",
          savedByName: savedBy?.name ?? null,
          sourceFileUrl: source ? await ctx.storage.getUrl(source.storageId) : null,
        };
      }),
    );
  },
});

export const getById = query({
  args: { noteId: v.id("clinical_notes") },
  handler: async (ctx, args) => {
    await requireClinicalUser(ctx);
    return await ctx.db.get(args.noteId);
  },
});

// Internal version used by the action
export const getResidentContext = internalQuery({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const lead = await ctx.db.get(args.leadId);
    if (!lead) return null;

    const assessments = await ctx.db
      .query("assessments")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .order("desc")
      .take(10);

    const incidents = await ctx.db
      .query("incidents")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId as Id<"leads">))
      .order("desc")
      .take(10);

    const activities = await ctx.db
      .query("activities")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .order("desc")
      .take(20);

    return { lead, assessments, incidents, activities };
  },
});

// ── Mutations ─────────────────────────────────────────────────────────────────

export const saveNote = mutation({
  args: {
    noteId: v.id("clinical_notes"),
    finalNote: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireClinicalUser(ctx);
    const note = await ctx.db.get(args.noteId);
    if (!note) throw new ConvexError({ message: "Note not found", code: "NOT_FOUND" });

    await ctx.db.patch(args.noteId, {
      finalNote: args.finalNote,
      savedBy: user._id,
      savedAt: new Date().toISOString(),
    });
    return args.noteId;
  },
});

export const createNote = mutation({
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
  },
  handler: async (ctx, args) => {
    const user = await requireClinicalUser(ctx);
    const id = await ctx.db.insert("clinical_notes", {
      ...args,
      generatedBy: user._id,
    });
    return id;
  },
});

export const deleteNote = mutation({
  args: { noteId: v.id("clinical_notes") },
  handler: async (ctx, args) => {
    await requireClinicalUser(ctx);
    const note = await ctx.db.get(args.noteId);
    if (!note) throw new ConvexError({ message: "Note not found", code: "NOT_FOUND" });
    await ctx.db.delete(args.noteId);
  },
});
