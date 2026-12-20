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
    .withIndex("by_token", (q) =>
      q.eq("tokenIdentifier", stableToken(identity)),
    )
    .unique();
}

// ─── Emergency Contacts ───────────────────────────────────────────

export const listEmergencyContacts = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return [];
    const contacts = await ctx.db
      .query("emergency_contacts")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .collect();
    return contacts.sort((a, b) => a.order - b.order);
  },
});

export const addEmergencyContact = mutation({
  args: {
    leadId: v.id("leads"),
    name: v.string(),
    relationship: v.string(),
    phone: v.string(),
    altPhone: v.optional(v.string()),
    email: v.optional(v.string()),
    isPrimary: v.boolean(),
    canMakeDecisions: v.boolean(),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const existing = await ctx.db
      .query("emergency_contacts")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .collect();
    const order = existing.length;
    // If setting as primary, unset others
    if (args.isPrimary) {
      for (const c of existing) {
        if (c.isPrimary) await ctx.db.patch(c._id, { isPrimary: false });
      }
    }
    return ctx.db.insert("emergency_contacts", {
      ...args,
      order,
      createdBy: user._id,
    });
  },
});

export const updateEmergencyContact = mutation({
  args: {
    id: v.id("emergency_contacts"),
    name: v.optional(v.string()),
    relationship: v.optional(v.string()),
    phone: v.optional(v.string()),
    altPhone: v.optional(v.string()),
    email: v.optional(v.string()),
    isPrimary: v.optional(v.boolean()),
    canMakeDecisions: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const { id, ...updates } = args;
    const contact = await ctx.db.get(id);
    if (!contact) throw new ConvexError({ message: "Contact not found", code: "NOT_FOUND" });
    // If setting as primary, unset others
    if (updates.isPrimary) {
      const others = await ctx.db
        .query("emergency_contacts")
        .withIndex("by_lead", (q) => q.eq("leadId", contact.leadId))
        .collect();
      for (const c of others) {
        if (c._id !== id && c.isPrimary) await ctx.db.patch(c._id, { isPrimary: false });
      }
    }
    await ctx.db.patch(id, updates);
  },
});

export const deleteEmergencyContact = mutation({
  args: { id: v.id("emergency_contacts") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    await ctx.db.delete(args.id);
  },
});

// ─── Profile Photo ────────────────────────────────────────────────

export const generatePhotoUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    return ctx.storage.generateUploadUrl();
  },
});

export const saveProfilePhoto = mutation({
  args: {
    leadId: v.id("leads"),
    storageId: v.id("_storage"),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    await ctx.db.patch(args.leadId, { photoStorageId: args.storageId });
  },
});

export const getPhotoUrl = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return null;
    const lead = await ctx.db.get(args.leadId);
    if (!lead?.photoStorageId) return null;
    return ctx.storage.getUrl(lead.photoStorageId);
  },
});

// ─── Medical / Insurance update ───────────────────────────────────

// Code status is changed only through codeStatus.review, which limits it to clinical roles and keeps a history
export const updateMedical = mutation({
  args: {
    leadId: v.id("leads"),
    diagnoses: v.optional(v.string()),
    medications: v.optional(v.string()),
    allergies: v.optional(v.string()),
    hospitalPreference: v.optional(v.string()),
    primaryPhysician: v.optional(v.string()),
    homeHealthAgency: v.optional(v.string()),
    hospiceAgency: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const { leadId, ...updates } = args;
    await ctx.db.patch(leadId, updates);
  },
});

export const updateInsurance = mutation({
  args: {
    leadId: v.id("leads"),
    insurancePrimary: v.optional(v.string()),
    insurancePrimaryId: v.optional(v.string()),
    insuranceSecondary: v.optional(v.string()),
    insuranceSecondaryId: v.optional(v.string()),
    medicaidNumber: v.optional(v.string()),
    medicareNumber: v.optional(v.string()),
    insuranceInfo: v.optional(v.string()),  // legacy free-text notes
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const { leadId, ...updates } = args;
    await ctx.db.patch(leadId, updates);
  },
});
