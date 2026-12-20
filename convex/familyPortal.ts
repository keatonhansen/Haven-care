import { stableToken } from "./authIdentity";
import { v, ConvexError } from "convex/values";
import { query, mutation } from "./_generated/server";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { can } from "./permissionGuard.ts";

// Helper: get the current staff user (must be authenticated staff)
async function requireStaffUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  const user = await ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
    .unique();
  if (!user) throw new ConvexError({ message: "User not found", code: "NOT_FOUND" });
  return user;
}

async function requireBillingStaff(ctx: QueryCtx | MutationCtx, user: Doc<"users">) {
  if (!(await can(ctx, user, "billing", "manage"))) {
    throw new ConvexError({ message: "Only the billing office can change billing access", code: "FORBIDDEN" });
  }
}

// Helper: the current user's family access entry for this resident (linked token first, then invite email)
export async function getFamilyAccess(ctx: QueryCtx | MutationCtx, leadId: Id<"leads">) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;

  // Try by tokenIdentifier first (already linked). Must match this resident: a family
  // member linked to one resident must not read another's records.
  const byToken = await ctx.db
    .query("family_access")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
    .filter((q) => q.eq(q.field("leadId"), leadId))
    .first();
  if (byToken) return byToken;

  // Try by email (invite not yet linked)
  if (identity.email) {
    const byEmail = await ctx.db
      .query("family_access")
      .withIndex("by_email", (q) => q.eq("inviteEmail", identity.email!))
      .filter((q) => q.eq(q.field("leadId"), leadId))
      .first();
    return byEmail ?? null;
  }
  return null;
}

// ─── Staff: manage family access ─────────────────────────────────────────────

export const listForLead = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    await requireStaffUser(ctx);
    return await ctx.db
      .query("family_access")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .collect();
  },
});

export const addFamilyMember = mutation({
  args: {
    leadId: v.id("leads"),
    inviteEmail: v.string(),
    name: v.string(),
    relationship: v.optional(v.string()),
    accessLevel: v.union(v.literal("view"), v.literal("view_documents")),
    billingAccess: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await requireStaffUser(ctx);
    if (args.billingAccess) await requireBillingStaff(ctx, user);
    // Prevent duplicates for same lead + email
    const existing = await ctx.db
      .query("family_access")
      .withIndex("by_email", (q) => q.eq("inviteEmail", args.inviteEmail))
      .filter((q) => q.eq(q.field("leadId"), args.leadId))
      .first();
    if (existing) throw new ConvexError({ message: "Family member already added", code: "CONFLICT" });
    return await ctx.db.insert("family_access", {
      leadId: args.leadId,
      inviteEmail: args.inviteEmail,
      name: args.name,
      relationship: args.relationship,
      accessLevel: args.accessLevel,
      billingAccess: args.billingAccess || undefined,
      active: true,
      createdBy: user._id,
    });
  },
});

export const updateFamilyMember = mutation({
  args: {
    id: v.id("family_access"),
    name: v.optional(v.string()),
    relationship: v.optional(v.string()),
    accessLevel: v.optional(v.union(v.literal("view"), v.literal("view_documents"))),
    billingAccess: v.optional(v.boolean()),
    active: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await requireStaffUser(ctx);
    const { id, ...fields } = args;
    const existing = await ctx.db.get("family_access", id);
    if (!existing) throw new ConvexError({ message: "Family member not found", code: "NOT_FOUND" });
    // Only the billing office decides who can see statements and pay
    if (fields.billingAccess !== undefined && fields.billingAccess !== (existing.billingAccess === true)) {
      await requireBillingStaff(ctx, user);
    }
    await ctx.db.patch(id, { ...fields, updatedBy: user._id });
  },
});

export const removeFamilyMember = mutation({
  args: { id: v.id("family_access") },
  handler: async (ctx, args) => {
    await requireStaffUser(ctx);
    await ctx.db.delete(args.id);
  },
});

// ─── Family portal: self-service queries ─────────────────────────────────────

// Called when a family member logs in — links their tokenIdentifier to the invite
export const linkFamilyAccount = mutation({
  args: { inviteEmail: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });

    const entries = await ctx.db
      .query("family_access")
      .withIndex("by_email", (q) => q.eq("inviteEmail", args.inviteEmail))
      .collect();

    for (const entry of entries) {
      if (!entry.tokenIdentifier) {
        await ctx.db.patch(entry._id, {
          tokenIdentifier: stableToken(identity),
          lastAccessAt: new Date().toISOString(),
        });
      }
    }
  },
});

// Get all residents this family member has access to
export const myResidents = query({
  args: {},
  handler: async (ctx): Promise<{ accessEntry: { _id: string; leadId: string; name: string; relationship?: string; accessLevel: "view" | "view_documents" }; resident: { _id: string; firstName: string; lastName: string; unitNumber?: string; stage: string; careLevel?: string; moveInDate?: string; dateOfBirth?: string; dietaryRestrictions?: string; allergies?: string; primaryPhysician?: string } | null }[]> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];

    // Find all access entries for this identity
    const byToken = await ctx.db
      .query("family_access")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
      .collect();

    const byEmail = identity.email
      ? await ctx.db
          .query("family_access")
          .withIndex("by_email", (q) => q.eq("inviteEmail", identity.email!))
          .collect()
      : [];

    // Merge, deduplicate
    const seen = new Set<string>();
    const allEntries = [...byToken, ...byEmail].filter((e) => {
      if (seen.has(e._id)) return false;
      seen.add(e._id);
      return e.active;
    });

    return await Promise.all(
      allEntries.map(async (entry) => {
        const resident = await ctx.db.get(entry.leadId);
        return {
          accessEntry: {
            _id: entry._id,
            leadId: entry.leadId,
            name: entry.name,
            relationship: entry.relationship,
            accessLevel: entry.accessLevel,
          },
          resident: resident
            ? {
                _id: resident._id,
                firstName: resident.firstName,
                lastName: resident.lastName,
                unitNumber: resident.unitNumber,
                stage: resident.stage,
                careLevel: resident.careLevel,
                moveInDate: resident.moveInDate,
                dateOfBirth: resident.dateOfBirth,
                dietaryRestrictions: resident.dietaryRestrictions,
                allergies: resident.allergies,
                primaryPhysician: resident.primaryPhysician,
              }
            : null,
        };
      })
    );
  },
});

// Get upcoming appointments for the resident (family view)
export const residentAppointments = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });

    // Verify access
    const access = await getFamilyAccess(ctx, args.leadId);
    if (!access || !access.active) throw new ConvexError({ message: "Access denied", code: "FORBIDDEN" });

    const now = new Date().toISOString();
    return await ctx.db
      .query("appointments")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .filter((q) => q.gte(q.field("startTime"), now))
      .order("asc")
      .take(10);
  },
});

// ─── Transportation (family view) ─────────────────────────────────────────────

export const familyUpcomingRides = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    // A family member can be linked to several residents, so match on this resident specifically
    const entries = await ctx.db
      .query("family_access")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .collect();
    const hasAccess = entries.some(
      (e) => e.active && (e.tokenIdentifier === stableToken(identity) || (!!identity.email && e.inviteEmail === identity.email)),
    );
    if (!hasAccess) return [];
    const now = new Date().toISOString();
    const rides = await ctx.db
      .query("rides")
      .withIndex("by_lead_and_pickup", (q) => q.eq("leadId", args.leadId).gte("pickupTime", now))
      .take(20);
    // Families only need the essentials, not driver notes or internal ids
    return rides
      .filter((r) => r.status !== "cancelled")
      .slice(0, 10)
      .map((r) => ({
        _id: r._id,
        pickupTime: r.pickupTime,
        returnTime: r.returnTime,
        destination: r.destination,
        purpose: r.purpose,
        escortNeeded: r.escortNeeded,
        wheelchairVan: r.wheelchairVan,
        status: r.status,
      }));
  },
});

// Get document checklist status for the resident (only if accessLevel = view_documents)
export const residentDocuments = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });

    const access = await getFamilyAccess(ctx, args.leadId);
    if (!access || !access.active) throw new ConvexError({ message: "Access denied", code: "FORBIDDEN" });
    if (access.accessLevel !== "view_documents") throw new ConvexError({ message: "Access denied", code: "FORBIDDEN" });

    return await ctx.db
      .query("documents")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .collect();
  },
});

// ─── Family Updates (staff posts, family reads) ───────────────────────────────

export const postFamilyUpdate = mutation({
  args: {
    leadId: v.id("leads"),
    content: v.string(),
    category: v.union(
      v.literal("general"),
      v.literal("health"),
      v.literal("activity"),
      v.literal("milestone"),
      v.literal("reminder"),
    ),
    visibleToFamily: v.optional(v.boolean()),
    photoStorageId: v.optional(v.id("_storage")),
  },
  handler: async (ctx, args) => {
    const user = await requireStaffUser(ctx);
    return await ctx.db.insert("family_updates", {
      leadId: args.leadId,
      content: args.content,
      category: args.category,
      visibleToFamily: args.visibleToFamily ?? true,
      postedBy: user._id,
      posterName: user.name ?? user.email ?? "Staff",
      photoStorageId: args.photoStorageId,
    });
  },
});

export const editFamilyUpdate = mutation({
  args: {
    id: v.id("family_updates"),
    content: v.string(),
    category: v.union(
      v.literal("general"),
      v.literal("health"),
      v.literal("activity"),
      v.literal("milestone"),
      v.literal("reminder"),
    ),
    visibleToFamily: v.boolean(),
    photoStorageId: v.optional(v.id("_storage")),
  },
  handler: async (ctx, args) => {
    await requireStaffUser(ctx);
    const { id, ...fields } = args;
    await ctx.db.patch(id, { ...fields, editedAt: new Date().toISOString() });
  },
});

// Staff: generate an upload URL for attaching a photo to a family update
export const generateUpdatePhotoUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireStaffUser(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

export const deleteFamilyUpdate = mutation({
  args: { id: v.id("family_updates") },
  handler: async (ctx, args) => {
    await requireStaffUser(ctx);
    await ctx.db.delete(args.id);
  },
});

// Staff: list all updates for a resident (visible + hidden)
export const listUpdatesForLead = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    await requireStaffUser(ctx);
    const updates = await ctx.db
      .query("family_updates")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .order("desc")
      .take(50);
    return await Promise.all(
      updates.map(async (u) => ({
        ...u,
        photoUrl: u.photoStorageId ? await ctx.storage.getUrl(u.photoStorageId) : null,
      }))
    );
  },
});

// Family: get visible updates for their resident
export const familyGetUpdates = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const access = await getFamilyAccess(ctx, args.leadId);
    if (!access || !access.active) throw new ConvexError({ message: "Access denied", code: "FORBIDDEN" });
    const updates = await ctx.db
      .query("family_updates")
      .withIndex("by_lead_and_visible", (q) =>
        q.eq("leadId", args.leadId).eq("visibleToFamily", true)
      )
      .order("desc")
      .take(20);
    return await Promise.all(
      updates.map(async (u) => ({
        ...u,
        photoUrl: u.photoStorageId ? await ctx.storage.getUrl(u.photoStorageId) : null,
      }))
    );
  },
});

// Family: read-only summary of active care plan goals for their resident
export const familyGetCarePlanSummary = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args): Promise<{ category: string; goal: string }[]> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const access = await getFamilyAccess(ctx, args.leadId);
    if (!access || !access.active) throw new ConvexError({ message: "Access denied", code: "FORBIDDEN" });
    const plans = await ctx.db
      .query("care_plans")
      .withIndex("by_lead_and_status", (q) => q.eq("leadId", args.leadId).eq("status", "active"))
      .collect();
    return plans.map((p) => ({ category: p.category, goal: p.goal }));
  },
});

// ─── Family Feedback / Satisfaction Survey ────────────────────────────────────

// Family: submit satisfaction feedback for their resident
export const submitFamilyFeedback = mutation({
  args: {
    leadId: v.id("leads"),
    rating: v.number(),
    comment: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const access = await getFamilyAccess(ctx, args.leadId);
    if (!access || !access.active) throw new ConvexError({ message: "Access denied", code: "FORBIDDEN" });
    if (args.rating < 1 || args.rating > 5) {
      throw new ConvexError({ message: "Rating must be between 1 and 5", code: "BAD_REQUEST" });
    }
    await ctx.db.insert("family_feedback", {
      leadId: args.leadId,
      familyAccessId: access._id,
      submitterName: access.name,
      rating: args.rating,
      comment: args.comment?.trim() || undefined,
    });
  },
});

// Staff: list all feedback (across all residents), newest first
export const listFeedback = query({
  args: {},
  handler: async (ctx) => {
    await requireStaffUser(ctx);
    const feedback = await ctx.db.query("family_feedback").order("desc").take(100);
    return await Promise.all(
      feedback.map(async (f) => {
        const resident = await ctx.db.get(f.leadId);
        return {
          ...f,
          residentName: resident ? `${resident.firstName} ${resident.lastName}` : "Unknown",
        };
      })
    );
  },
});

// Staff: mark feedback as reviewed
export const markFeedbackReviewed = mutation({
  args: { id: v.id("family_feedback") },
  handler: async (ctx, args) => {
    const user = await requireStaffUser(ctx);
    await ctx.db.patch(args.id, {
      reviewedAt: new Date().toISOString(),
      reviewedBy: user._id,
    });
  },
});

// Family: upcoming community events
export const familyGetUpcomingEvents = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const access = await getFamilyAccess(ctx, args.leadId);
    if (!access || !access.active) throw new ConvexError({ message: "Access denied", code: "FORBIDDEN" });

    const now = new Date().toISOString();
    const events = await ctx.db
      .query("community_events")
      .withIndex("by_start", (q) => q.gte("startTime", now))
      .order("asc")
      .take(10);

    // Filter out cancelled
    return events.filter((e) => !e.cancelledAt);
  },
});

// Family: get resident photo URL
export const familyGetResidentPhoto = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args): Promise<string | null> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const access = await getFamilyAccess(ctx, args.leadId);
    if (!access || !access.active) return null;
    const resident = await ctx.db.get(args.leadId);
    if (!resident?.photoStorageId) return null;
    return ctx.storage.getUrl(resident.photoStorageId);
  },
});

// Get active announcements (audience = all) for family
export const familyAnnouncements = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];

    const now = new Date().toISOString();
    const all = await ctx.db.query("announcements").collect();
    return all
      .filter((a) => {
        if (a.audience && a.audience !== "all") return false;
        if (a.expiresAt && a.expiresAt < now) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.pinned && !b.pinned) return -1;
        if (!a.pinned && b.pinned) return 1;
        return b._creationTime - a._creationTime;
      })
      .slice(0, 10);
  },
});
