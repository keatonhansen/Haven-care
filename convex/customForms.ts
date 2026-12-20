import { stableToken } from "./authIdentity";
import { query, mutation } from "./residentServer";
import { v, ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

// ─── Types ────────────────────────────────────────────────────────────────────
// FormField is stored as JSON in the `fields` column
// type FormField = {
//   id: string;          // uuid
//   type: "text" | "textarea" | "number" | "select" | "multiselect" | "checkbox" | "date";
//   label: string;
//   required: boolean;
//   placeholder?: string;
//   options?: string[];   // for select / multiselect
// }

async function getUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
    .unique();
}

async function requireUser(ctx: QueryCtx | MutationCtx) {
  const user = await getUser(ctx);
  if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  return user;
}

async function requireAdmin(ctx: QueryCtx | MutationCtx) {
  const user = await requireUser(ctx);
  if (user.role !== "admin") throw new ConvexError({ message: "Admin access required", code: "FORBIDDEN" });
  return user;
}

// ─── Queries ──────────────────────────────────────────────────────────────────

export const list = query({
  args: {
    includeInactive: v.optional(v.boolean()),
    category: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireUser(ctx);
    let forms = await ctx.db.query("custom_forms").collect();
    if (!args.includeInactive) {
      forms = forms.filter((f) => f.isActive);
    }
    if (args.category) {
      forms = forms.filter((f) => f.category === args.category);
    }
    return forms.sort((a, b) => b._creationTime - a._creationTime);
  },
});

export const getById = query({
  args: { id: v.id("custom_forms") },
  handler: async (ctx, args) => {
    await requireUser(ctx);
    return ctx.db.get(args.id);
  },
});

export const listSubmissions = query({
  args: {
    formId: v.optional(v.id("custom_forms")),
    leadId: v.optional(v.id("leads")),
  },
  handler: async (ctx, args): Promise<Array<{
    _id: Id<"form_submissions">;
    _creationTime: number;
    formId: Id<"custom_forms">;
    leadId?: Id<"leads">;
    answers: string;
    submittedBy: Id<"users">;
    submittedAt: string;
    notes?: string;
    formTitle: string;
    submitterName: string;
    leadName?: string;
  }>> => {
    await requireUser(ctx);
    let submissions;
    if (args.formId && args.leadId) {
      submissions = await ctx.db
        .query("form_submissions")
        .withIndex("by_form_and_lead", (q) =>
          q.eq("formId", args.formId!).eq("leadId", args.leadId)
        )
        .order("desc")
        .collect();
    } else if (args.formId) {
      submissions = await ctx.db
        .query("form_submissions")
        .withIndex("by_form", (q) => q.eq("formId", args.formId!))
        .order("desc")
        .collect();
    } else if (args.leadId) {
      submissions = await ctx.db
        .query("form_submissions")
        .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
        .order("desc")
        .collect();
    } else {
      submissions = await ctx.db.query("form_submissions").order("desc").take(100);
    }

    return Promise.all(
      submissions.map(async (s) => {
        const form = await ctx.db.get(s.formId);
        const submitter = await ctx.db.get(s.submittedBy);
        const lead = s.leadId ? await ctx.db.get(s.leadId) : null;
        return {
          ...s,
          formTitle: form?.title ?? "Deleted Form",
          submitterName: submitter?.name ?? "Unknown",
          leadName: lead ? `${lead.firstName} ${lead.lastName}` : undefined,
        };
      })
    );
  },
});

export const getSubmission = query({
  args: { id: v.id("form_submissions") },
  handler: async (ctx, args) => {
    await requireUser(ctx);
    const sub = await ctx.db.get(args.id);
    if (!sub) return null;
    const form = await ctx.db.get(sub.formId);
    const submitter = await ctx.db.get(sub.submittedBy);
    const lead = sub.leadId ? await ctx.db.get(sub.leadId) : null;
    return {
      ...sub,
      form,
      submitterName: submitter?.name ?? "Unknown",
      leadName: lead ? `${lead.firstName} ${lead.lastName}` : undefined,
    };
  },
});

export const getStats = query({
  args: {},
  handler: async (ctx) => {
    await requireUser(ctx);
    const forms = await ctx.db.query("custom_forms").collect();
    const submissions = await ctx.db.query("form_submissions").collect();
    return {
      totalForms: forms.filter((f) => f.isActive).length,
      totalSubmissions: submissions.length,
      byCategory: forms.reduce<Record<string, number>>((acc, f) => {
        if (f.isActive) acc[f.category] = (acc[f.category] ?? 0) + 1;
        return acc;
      }, {}),
    };
  },
});

// ─── Mutations ────────────────────────────────────────────────────────────────

export const create = mutation({
  args: {
    title: v.string(),
    description: v.optional(v.string()),
    category: v.union(
      v.literal("intake"),
      v.literal("assessment"),
      v.literal("satisfaction"),
      v.literal("incident"),
      v.literal("other"),
    ),
    fields: v.string(), // JSON string
  },
  handler: async (ctx, args) => {
    const user = await requireAdmin(ctx);
    return ctx.db.insert("custom_forms", {
      ...args,
      isActive: true,
      createdBy: user._id,
    });
  },
});

export const update = mutation({
  args: {
    id: v.id("custom_forms"),
    title: v.optional(v.string()),
    description: v.optional(v.string()),
    category: v.optional(v.union(
      v.literal("intake"),
      v.literal("assessment"),
      v.literal("satisfaction"),
      v.literal("incident"),
      v.literal("other"),
    )),
    fields: v.optional(v.string()),
    isActive: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await requireAdmin(ctx);
    const { id, ...updates } = args;
    await ctx.db.patch(id, { ...updates, updatedBy: user._id });
  },
});

export const remove = mutation({
  args: { id: v.id("custom_forms") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    await ctx.db.patch(args.id, { isActive: false });
  },
});

export const submitForm = mutation({
  args: {
    formId: v.id("custom_forms"),
    leadId: v.optional(v.id("leads")),
    answers: v.string(), // JSON
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const form = await ctx.db.get(args.formId);
    if (!form || !form.isActive) {
      throw new ConvexError({ message: "Form not found or inactive", code: "NOT_FOUND" });
    }
    return ctx.db.insert("form_submissions", {
      formId: args.formId,
      leadId: args.leadId,
      answers: args.answers,
      notes: args.notes,
      submittedBy: user._id,
      submittedAt: new Date().toISOString(),
    });
  },
});

export const deleteSubmission = mutation({
  args: { id: v.id("form_submissions") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    await ctx.db.delete(args.id);
  },
});
