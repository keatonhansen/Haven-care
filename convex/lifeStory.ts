import { stableToken } from "./authIdentity";
import { v } from "convex/values";
import { mutation, query, publicMutation, publicQuery } from "./residentServer";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, getCurrentUser } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { fail } from "./maintenanceAccess.ts";
import {
  LIMITS, MAX_PENDING_PER_FAMILY, SECTION_LABELS, cleanSections, mergeSuggestion,
  sectionKeyValidator, sectionsValidator, validateStory, validateSuggestion,
} from "./lifeStoryLogic.ts";

/** Who hears about new family contributions waiting for review. */
const REVIEW_ALERT_ROLES = new Set(["admin", "activities", "nursing", "clinical"]);
const MAX_PENDING_SHOWN = 50;
const MAX_FAMILY_HISTORY = 20;

const staffName = (u: Doc<"users">) => u.name ?? u.email ?? "Staff";
const residentName = (l: Doc<"leads">) => `${l.firstName} ${l.lastName}`.trim();

/** Signed-in staff with a role who can see this resident's community. Null when not allowed. */
async function staffScope(ctx: QueryCtx | MutationCtx, leadId: Id<"leads">) {
  const user = await getCurrentUser(ctx);
  if (!user?.role) return null;
  const lead = await ctx.db.get("leads", leadId);
  if (!lead?.locationId || !canAccessLocation(user, lead.locationId)) return null;
  return { user, lead, locationId: lead.locationId };
}

async function requireStaff(ctx: MutationCtx, leadId: Id<"leads">) {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Please sign in");
  if (!user.role) return fail("FORBIDDEN", "Your account doesn't have a staff role yet");
  const scope = await staffScope(ctx, leadId);
  if (!scope) return fail("FORBIDDEN", "You don't have access to this resident");
  return scope;
}

/** The active family access entry for this exact resident, matched by sign-in or invite email. */
async function familyEntry(ctx: QueryCtx | MutationCtx, leadId: Id<"leads">) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  const entries = await ctx.db.query("family_access").withIndex("by_lead", (q) => q.eq("leadId", leadId)).take(50);
  return entries.find(
    (e) => e.active && (e.tokenIdentifier === stableToken(identity) || (!!identity.email && e.inviteEmail === identity.email)),
  ) ?? null;
}

const storyOf = (ctx: QueryCtx, leadId: Id<"leads">) =>
  ctx.db.query("resident_life_stories").withIndex("by_lead", (q) => q.eq("leadId", leadId)).unique();

const pendingFor = (ctx: QueryCtx, leadId: Id<"leads">) =>
  ctx.db.query("life_story_suggestions")
    .withIndex("by_lead_and_status", (q) => q.eq("leadId", leadId).eq("status", "pending"))
    .take(MAX_PENDING_SHOWN);

async function writeStory(
  ctx: MutationCtx,
  scope: { user: Doc<"users">; lead: Doc<"leads">; locationId: Id<"locations"> },
  patch: { preferredName?: string; sections: Doc<"resident_life_stories">["sections"] },
) {
  const existing = await storyOf(ctx, scope.lead._id);
  const fields = { ...patch, updatedAt: new Date().toISOString(), updatedByName: staffName(scope.user) };
  if (existing) {
    await ctx.db.patch("resident_life_stories", existing._id, fields);
    return existing._id;
  }
  return await ctx.db.insert("resident_life_stories", { leadId: scope.lead._id, locationId: scope.locationId, ...fields });
}

// ─── Staff ───────────────────────────────────────────────────────────────────

/** The story, the review queue, and who's on the resident's family list. */
export const forResident = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, { leadId }) => {
    const scope = await staffScope(ctx, leadId);
    if (!scope) return null;
    const [story, pending, location] = await Promise.all([
      storyOf(ctx, leadId),
      pendingFor(ctx, leadId),
      ctx.db.get("locations", scope.locationId),
    ]);
    return {
      resident: {
        name: residentName(scope.lead),
        firstName: scope.lead.firstName,
        unitNumber: scope.lead.unitNumber ?? null,
        careLevel: scope.lead.careLevel ?? null,
        allergies: scope.lead.allergies ?? null,
        dietaryRestrictions: scope.lead.dietaryRestrictions ?? null,
        locationName: location?.name ?? "",
      },
      story: story
        ? { preferredName: story.preferredName ?? null, sections: story.sections, updatedAt: story.updatedAt, updatedByName: story.updatedByName }
        : null,
      pending: pending.sort((a, b) => a._creationTime - b._creationTime),
    };
  },
});

export const save = mutation({
  args: { leadId: v.id("leads"), preferredName: v.optional(v.string()), sections: sectionsValidator },
  handler: async (ctx, args) => {
    const scope = await requireStaff(ctx, args.leadId);
    const problem = validateStory(args.preferredName, args.sections);
    if (problem) return fail("BAD_REQUEST", problem);
    const preferredName = args.preferredName?.trim() || undefined;
    const sections = cleanSections(args.sections);
    const id = await writeStory(ctx, scope, { preferredName, sections });
    await logAction(ctx, {
      action: "update", resourceType: "life_story", resourceId: id, resourceLabel: residentName(scope.lead),
      description: `Updated ${residentName(scope.lead)}'s life story`, leadId: scope.lead._id,
    });
    return id;
  },
});

/** Adds a family suggestion to its section. Staff may tidy the wording first. */
export const approve = mutation({
  args: { id: v.id("life_story_suggestions"), text: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const suggestion = await ctx.db.get("life_story_suggestions", args.id);
    if (!suggestion) return fail("NOT_FOUND", "Suggestion not found");
    if (suggestion.status !== "pending") return fail("CONFLICT", "This suggestion was already reviewed");
    const scope = await requireStaff(ctx, suggestion.leadId);
    const text = args.text ?? suggestion.text;
    const problem = validateSuggestion(text);
    if (problem) return fail("BAD_REQUEST", problem);

    const story = await storyOf(ctx, suggestion.leadId);
    const sections = { ...(story?.sections ?? {}) };
    const merged = mergeSuggestion(sections[suggestion.section], text);
    if ("error" in merged) return fail("BAD_REQUEST", merged.error);
    sections[suggestion.section] = merged.text;
    await writeStory(ctx, scope, { preferredName: story?.preferredName, sections });

    await ctx.db.patch("life_story_suggestions", suggestion._id, {
      status: "approved", text: text.trim(), reviewedAt: new Date().toISOString(), reviewedByName: staffName(scope.user),
    });
    await logAction(ctx, {
      action: "update", resourceType: "life_story_suggestion", resourceId: suggestion._id, resourceLabel: suggestion.submitterName,
      description: `Added ${suggestion.submitterName}'s note to "${SECTION_LABELS[suggestion.section]}" in ${residentName(scope.lead)}'s life story`,
      leadId: scope.lead._id,
    });
    return null;
  },
});

export const decline = mutation({
  args: { id: v.id("life_story_suggestions"), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const suggestion = await ctx.db.get("life_story_suggestions", args.id);
    if (!suggestion) return fail("NOT_FOUND", "Suggestion not found");
    if (suggestion.status !== "pending") return fail("CONFLICT", "This suggestion was already reviewed");
    const scope = await requireStaff(ctx, suggestion.leadId);
    const note = args.note?.trim() || undefined;
    if ((note?.length ?? 0) > LIMITS.reviewNote) return fail("BAD_REQUEST", `Note must be ${LIMITS.reviewNote} characters or fewer`);
    await ctx.db.patch("life_story_suggestions", suggestion._id, {
      status: "declined", reviewNote: note, reviewedAt: new Date().toISOString(), reviewedByName: staffName(scope.user),
    });
    await logAction(ctx, {
      action: "update", resourceType: "life_story_suggestion", resourceId: suggestion._id, resourceLabel: suggestion.submitterName,
      description: `Declined ${suggestion.submitterName}'s life story note for ${residentName(scope.lead)}`, leadId: scope.lead._id,
    });
    return null;
  },
});

// ─── Family portal ───────────────────────────────────────────────────────────

/** What a family member sees: the approved story and their own contributions. */
export const familyView = publicQuery({
  args: { leadId: v.id("leads") },
  handler: async (ctx, { leadId }) => {
    const entry = await familyEntry(ctx, leadId);
    if (!entry) return null;
    const [story, mine] = await Promise.all([
      storyOf(ctx, leadId),
      ctx.db.query("life_story_suggestions")
        .withIndex("by_family_and_status", (q) => q.eq("familyAccessId", entry._id))
        .order("desc")
        .take(MAX_FAMILY_HISTORY),
    ]);
    return {
      preferredName: story?.preferredName ?? null,
      sections: story?.sections ?? {},
      mine: mine
        .filter((s) => s.leadId === leadId)
        .map((s) => ({
          _id: s._id, _creationTime: s._creationTime, section: s.section, text: s.text,
          status: s.status, reviewNote: s.reviewNote ?? null, reviewedAt: s.reviewedAt ?? null,
        })),
    };
  },
});

export const familySuggest = publicMutation({
  args: { leadId: v.id("leads"), section: sectionKeyValidator, text: v.string() },
  handler: async (ctx, args) => {
    const entry = await familyEntry(ctx, args.leadId);
    if (!entry) return fail("FORBIDDEN", "You don't have access to this resident");
    const lead = await ctx.db.get("leads", args.leadId);
    if (!lead?.locationId) return fail("NOT_FOUND", "Resident not found");
    const problem = validateSuggestion(args.text);
    if (problem) return fail("BAD_REQUEST", problem);
    const waiting = await ctx.db.query("life_story_suggestions")
      .withIndex("by_family_and_status", (q) => q.eq("familyAccessId", entry._id).eq("status", "pending"))
      .take(MAX_PENDING_PER_FAMILY);
    if (waiting.length >= MAX_PENDING_PER_FAMILY) {
      return fail("BAD_REQUEST", "You have several notes waiting for staff to review. Please check back once they've been reviewed.");
    }

    const id = await ctx.db.insert("life_story_suggestions", {
      leadId: lead._id, locationId: lead.locationId, section: args.section, text: args.text.trim(),
      familyAccessId: entry._id, submitterName: entry.name, relationship: entry.relationship, status: "pending",
    });

    const staff = await ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", lead.locationId)).take(200);
    for (const u of staff) {
      if (!u.role || !REVIEW_ALERT_ROLES.has(u.role) || u.isActive === false) continue;
      await ctx.db.insert("notifications", {
        userId: u._id,
        type: "life_story",
        title: `Life story note for ${residentName(lead)}`,
        body: `${entry.name}${entry.relationship ? ` (${entry.relationship})` : ""} shared something for "${SECTION_LABELS[args.section]}". Review it on the Life Story tab.`,
        leadId: lead._id,
      });
    }
    return id;
  },
});

export const familyWithdraw = publicMutation({
  args: { id: v.id("life_story_suggestions") },
  handler: async (ctx, { id }) => {
    const suggestion = await ctx.db.get("life_story_suggestions", id);
    if (!suggestion) return fail("NOT_FOUND", "Note not found");
    const entry = await familyEntry(ctx, suggestion.leadId);
    if (!entry || entry._id !== suggestion.familyAccessId) return fail("FORBIDDEN", "You can only remove your own notes");
    if (suggestion.status !== "pending") return fail("CONFLICT", "Staff already reviewed this note");
    await ctx.db.delete("life_story_suggestions", id);
    return null;
  },
});
