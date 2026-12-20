import { stableToken } from "./authIdentity";
import { mutation, query } from "./residentServer";
import { v } from "convex/values";
import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { internal } from "./_generated/api";
import { logAction } from "./auditLog.ts";
import { placeInRoom, startTurnover } from "./rooms.ts";
import { requireUsableAgency } from "./placementAgencies.ts";
import { activeBreakGlass } from "./securityAccess.ts";
import { activeSessionFor } from "./staffSessions.ts";
import { redactLeadPhi } from "./securityLogic.ts";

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

// Corporate sees every location. Everyone else is scoped to their own location only.
// A lead with no locationId (legacy data) is treated as inaccessible to location staff.
function canAccessLead(user: Doc<"users">, lead: Doc<"leads">): boolean {
  if (user.role === "corporate") return true;
  return !!user.locationId && lead.locationId === user.locationId;
}

async function requireLeadAccess(ctx: QueryCtx | MutationCtx, user: Doc<"users">, leadId: Id<"leads">) {
  const lead = await ctx.db.get(leadId);
  if (!lead) throw new ConvexError({ message: "Lead not found", code: "NOT_FOUND" });
  if (!canAccessLead(user, lead)) {
    throw new ConvexError({ message: "Not authorized for this location", code: "FORBIDDEN" });
  }
  return lead;
}

const stageValidator = v.union(
  v.literal("inquiry"),
  v.literal("tour"),
  v.literal("application"),
  v.literal("approved"),
  v.literal("moved_in"),
  v.literal("moved_out"),
);

const sourceValidator = v.union(
  v.literal("website"),
  v.literal("referral"),
  v.literal("walk_in"),
  v.literal("phone"),
  v.literal("social_media"),
  v.literal("hospital"),
  v.literal("other"),
);

export const create = mutation({
  args: {
    firstName: v.string(),
    lastName: v.string(),
    dateOfBirth: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    address: v.optional(v.string()),
    poaName: v.optional(v.string()),
    poaPhone: v.optional(v.string()),
    poaEmail: v.optional(v.string()),
    poaRelationship: v.optional(v.string()),
    stage: stageValidator,
    source: v.optional(sourceValidator),
    campaignId: v.optional(v.id("campaigns")),
    assignedTo: v.optional(v.id("users")),
    unitNumber: v.optional(v.string()),
    careLevel: v.optional(v.string()),
    notes: v.optional(v.string()),
    locationId: v.optional(v.id("locations")),
    nextFollowUpDate: v.optional(v.string()),
    agencyId: v.optional(v.id("placement_agencies")),
    agencyAdvisor: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user)
      throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    // Location staff always create leads in their own location. Corporate must specify one.
    const locationId = user.role === "corporate" ? args.locationId : user.locationId;
    if (!locationId) {
      throw new ConvexError({ message: "A location is required to create a lead", code: "BAD_REQUEST" });
    }
    if (args.agencyId) await requireUsableAgency(ctx, user, args.agencyId, locationId);
    const { locationId: _ignored, agencyAdvisor, ...rest } = args;
    const leadId = await ctx.db.insert("leads", {
      ...rest,
      ...(args.agencyId && agencyAdvisor?.trim() && { agencyAdvisor: agencyAdvisor.trim().slice(0, 120) }),
      locationId,
      createdBy: user._id,
    });
    await ctx.db.insert("activities", {
      leadId,
      userId: user._id,
      type: "stage_change",
      content: `Lead created in ${args.stage} stage`,
    });
    await logAction(ctx, {
      action: "lead.create",
      resourceType: "lead",
      resourceId: leadId,
      resourceLabel: `${args.firstName} ${args.lastName}`,
      description: `Created lead for ${args.firstName} ${args.lastName} (${args.stage})`,
      leadId,
    });
    return leadId;
  },
});

export const list = query({
  args: {
    stage: v.optional(stageValidator),
    // Corporate can optionally filter down to a single location. Ignored for location staff.
    locationId: v.optional(v.id("locations")),
    // Lost/disqualified leads are hidden from the active pipeline by default
    includeLost: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return [];

    // Location staff are always scoped to their own location, regardless of what's requested
    const effectiveLocationId = user.role === "corporate" ? args.locationId : user.locationId;

    let results;
    if (effectiveLocationId && args.stage) {
      results = await ctx.db
        .query("leads")
        .withIndex("by_location_and_stage", (q) =>
          q.eq("locationId", effectiveLocationId).eq("stage", args.stage!),
        )
        .collect();
    } else if (effectiveLocationId) {
      results = await ctx.db
        .query("leads")
        .withIndex("by_location", (q) => q.eq("locationId", effectiveLocationId))
        .collect();
    } else if (user.role !== "corporate") {
      // Corporate with no location filter selected, or a location staff member without
      // an assigned location (nothing to scope to, so nothing is returned).
      return [];
    } else if (args.stage) {
      results = await ctx.db
        .query("leads")
        .withIndex("by_stage", (q) => q.eq("stage", args.stage!))
        .collect();
    } else {
      results = await ctx.db.query("leads").collect();
    }

    // Date of birth and diagnoses never go to the browser in lists; see security.revealField
    return (args.includeLost ? results : results.filter((l) => !l.lostAt)).map(redactLeadPhi);
  },
});

export const get = query({
  // A string, not v.id: a malformed id in the address bar shows "not found" instead of crashing
  args: { id: v.string(), sessionId: v.optional(v.id("staff_sessions")) },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return null;
    // The full record needs a signed-in session that passed MFA, isn't locked or idle, and is under 12 hours old
    if (!(await activeSessionFor(ctx, user._id, args.sessionId))) return null;
    const leadId = ctx.db.normalizeId("leads", args.id);
    if (!leadId) return null;
    const lead = await ctx.db.get(leadId);
    if (!lead) return null;
    // Emergency (break-glass) access opens the full record for a short, audited window
    const emergency = await activeBreakGlass(ctx, user._id, lead._id);
    if (!canAccessLead(user, lead) && !emergency) return null;

    // Maintenance staff see only non-PHI operational fields
    if (user.role === "maintenance" && !emergency) {
      return {
        _id: lead._id,
        _creationTime: lead._creationTime,
        firstName: lead.firstName,
        lastName: lead.lastName,
        unitNumber: lead.unitNumber,
        stage: lead.stage,
        careLevel: lead.careLevel,
        laundryService: lead.laundryService,
        phoneMount: lead.phoneMount,
        tvMount: lead.tvMount,
        createdBy: lead.createdBy,
      };
    }

    // Date of birth and diagnoses stay hidden until someone clicks Show (security.revealField logs it)
    return redactLeadPhi(lead);
  },
});

export const updateStage = mutation({
  args: {
    id: v.id("leads"),
    stage: stageValidator,
    moveInDate: v.optional(v.string()),
    unitNumber: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user)
      throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    await requireLeadAccess(ctx, user, args.id);
    const { id, stage, moveInDate, unitNumber } = args;
    const before = await ctx.db.get(id);
    await ctx.db.patch(id, {
      stage,
      // Keep the move-out date for occupancy history if staff didn't enter one
      ...(stage === "moved_out" && !before?.moveOutDate && { moveOutDate: new Date().toISOString().slice(0, 10) }),
      ...(moveInDate !== undefined && { moveInDate }),
      ...(unitNumber !== undefined && { unitNumber }),
    });
    await ctx.db.insert("activities", {
      leadId: id,
      userId: user._id,
      type: "stage_change",
      content: `Stage changed to ${stage}`,
    });
    const lead = await ctx.db.get(id);
    await logAction(ctx, {
      action: "lead.stage_change",
      resourceType: "lead",
      resourceId: id,
      resourceLabel: lead ? `${lead.firstName} ${lead.lastName}` : undefined,
      description: `Stage changed to "${stage}"${moveInDate ? ` — move-in ${moveInDate}` : ""}`,
      leadId: id,
    });

    // Broadcast move-in notification to all staff roles
    if (stage === "moved_in") {
      await ctx.scheduler.runAfter(0, internal.moveInBroadcast.broadcastMoveIn, { leadId: id });
      await placeInRoom(ctx, id, unitNumber ?? lead?.unitNumber);
    }
    // The apartment goes into turnover once the resident leaves
    if (stage === "moved_out") await startTurnover(ctx, id);
  },
});

export const update = mutation({
  args: {
    id: v.id("leads"),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
    dateOfBirth: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    address: v.optional(v.string()),
    poaName: v.optional(v.string()),
    poaPhone: v.optional(v.string()),
    poaEmail: v.optional(v.string()),
    poaRelationship: v.optional(v.string()),
    responsiblePartyName: v.optional(v.string()),
    responsiblePartyRelationship: v.optional(v.string()),
    responsiblePartyPhone: v.optional(v.string()),
    assignedTo: v.optional(v.id("users")),
    unitNumber: v.optional(v.string()),
    careLevel: v.optional(v.string()),
    moveInDate: v.optional(v.string()),
    moveOutDate: v.optional(v.string()),
    notes: v.optional(v.string()),
    preferredName: v.optional(v.string()),
    chalkName: v.optional(v.string()),
    shirtSize: v.optional(v.string()),
    dietaryRestrictions: v.optional(v.string()),
    allergies: v.optional(v.string()),
    hobbies: v.optional(v.string()),
    transportNeeds: v.optional(v.string()),
    mobilityAids: v.optional(v.string()),
    primaryPhysician: v.optional(v.string()),
    insuranceInfo: v.optional(v.string()),
    laundryService: v.optional(v.boolean()),
    phoneMount: v.optional(v.boolean()),
    tvMount: v.optional(v.boolean()),
    campaignId: v.optional(v.id("campaigns")),
    nextFollowUpDate: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user)
      throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const { id, ...rest } = args;
    const before = await requireLeadAccess(ctx, user, id);
    await ctx.db.patch(id, rest);
    await logAction(ctx, {
      action: "lead.update",
      resourceType: "lead",
      resourceId: id,
      resourceLabel: before ? `${before.firstName} ${before.lastName}` : undefined,
      description: `Updated resident profile (${Object.keys(rest).join(", ")})`,
      // The audit trail notes that DOB/diagnoses changed without copying the values into it
      before: before ? (({ _id, _creationTime, createdBy, dateOfBirth, diagnoses, ...b }) => ({ ...b, ...(dateOfBirth ? { dateOfBirth: "(hidden)" } : {}), ...(diagnoses ? { diagnoses: "(hidden)" } : {}) }))(before) : undefined,
      after: ({ ...rest, ...(rest.dateOfBirth !== undefined ? { dateOfBirth: "(hidden)" } : {}) }) as Record<string, unknown>,
      leadId: id,
    });
  },
});

export const addActivity = mutation({
  args: {
    leadId: v.id("leads"),
    type: v.union(
      v.literal("note"),
      v.literal("stage_change"),
      v.literal("call"),
      v.literal("tour"),
      v.literal("email"),
    ),
    content: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user)
      throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    await requireLeadAccess(ctx, user, args.leadId);
    await ctx.db.insert("activities", {
      leadId: args.leadId,
      userId: user._id,
      type: args.type,
      content: args.content,
    });
  },
});

export const getActivities = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return [];
    const lead = await ctx.db.get(args.leadId);
    if (!lead || !canAccessLead(user, lead)) return [];
    return ctx.db
      .query("activities")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .order("desc")
      .collect();
  },
});

export const remove = mutation({
  args: { id: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user)
      throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    if (user.role !== "admin" && user.role !== "sales" && user.role !== "corporate")
      throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
    await requireLeadAccess(ctx, user, args.id);
    await ctx.db.delete(args.id);
  },
});

const lostReasonValidator = v.union(
  v.literal("chose_competitor"),
  v.literal("cost"),
  v.literal("passed_away"),
  v.literal("chose_home_care"),
  v.literal("not_ready"),
  v.literal("unresponsive"),
  v.literal("other"),
);

// Mark a prospect as lost/disqualified. Keeps the lead record (and its full activity
// history) for loss-reason reporting, but hides it from the active pipeline by default.
export const markLost = mutation({
  args: {
    id: v.id("leads"),
    lostReason: lostReasonValidator,
    lostNotes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user)
      throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const lead = await requireLeadAccess(ctx, user, args.id);
    if (lead.stage === "moved_in" || lead.stage === "moved_out") {
      throw new ConvexError({ message: "Cannot mark a moved-in resident as lost", code: "BAD_REQUEST" });
    }
    const lostAt = new Date().toISOString();
    await ctx.db.patch(args.id, {
      lostAt,
      lostReason: args.lostReason,
      lostNotes: args.lostNotes,
      nextFollowUpDate: undefined,
    });
    await ctx.db.insert("activities", {
      leadId: args.id,
      userId: user._id,
      type: "note",
      content: `Marked as lost (${args.lostReason})${args.lostNotes ? `: ${args.lostNotes}` : ""}`,
    });
    await logAction(ctx, {
      action: "lead.mark_lost",
      resourceType: "lead",
      resourceId: args.id,
      resourceLabel: `${lead.firstName} ${lead.lastName}`,
      description: `Marked lead as lost (${args.lostReason})`,
      leadId: args.id,
    });
  },
});

// Bring a lost lead back into the active pipeline
export const reactivate = mutation({
  args: { id: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user)
      throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const lead = await requireLeadAccess(ctx, user, args.id);
    await ctx.db.patch(args.id, { lostAt: undefined, lostReason: undefined, lostNotes: undefined });
    await ctx.db.insert("activities", {
      leadId: args.id,
      userId: user._id,
      type: "note",
      content: "Lead reactivated into the pipeline",
    });
    await logAction(ctx, {
      action: "lead.reactivate",
      resourceType: "lead",
      resourceId: args.id,
      resourceLabel: `${lead.firstName} ${lead.lastName}`,
      description: "Reactivated lead into the pipeline",
      leadId: args.id,
    });
  },
});

// Set or clear the next follow-up date for a lead
export const setFollowUp = mutation({
  args: {
    id: v.id("leads"),
    nextFollowUpDate: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user)
      throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    await requireLeadAccess(ctx, user, args.id);
    await ctx.db.patch(args.id, { nextFollowUpDate: args.nextFollowUpDate });
  },
});

// Active leads whose next follow-up date is today or in the past — the sales team's
// "don't let a lead go stale" queue.
export const needsFollowUp = query({
  args: {},
  handler: async (ctx) => {
    const user = await getUser(ctx);
    if (!user) return [];
    const today = new Date().toISOString().slice(0, 10);

    const effectiveLocationId = user.role === "corporate" ? undefined : user.locationId;
    if (user.role !== "corporate" && !effectiveLocationId) return [];

    const candidates = effectiveLocationId
      ? await ctx.db.query("leads").withIndex("by_location", (q) => q.eq("locationId", effectiveLocationId)).collect()
      : await ctx.db.query("leads").collect();

    return candidates
      .filter((l) => l.nextFollowUpDate && l.nextFollowUpDate <= today && !l.lostAt && l.stage !== "moved_in" && l.stage !== "moved_out")
      .sort((a, b) => (a.nextFollowUpDate ?? "").localeCompare(b.nextFollowUpDate ?? ""))
      .map(redactLeadPhi);
  },
});
