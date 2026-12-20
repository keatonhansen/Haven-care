import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, getCurrentUser, isCorporate, defaultLocation } from "./locationScope";
import { logAction } from "./auditLog";
import { can } from "./permissionGuard.ts";
import { INCIDENT_TYPE_LABELS, STATE_REPORTABLE } from "./incidentTypes";
import {
  isGrievanceOverdue, isQuarter, meetingProblem, meetingStatus, quarterOf, quarterRange, recentQuarters, reviewStatus, summarizeQuarter,
  type Quarter,
} from "./qaLogic";


function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

/** Corporate may pick a location; everyone else works their own. */
function resolveLocation(user: Doc<"users">, locationId?: Id<"locations">): Id<"locations"> | null {
  const id = isCorporate(user) ? locationId ?? defaultLocation(user) : user.locationId;
  return id && canAccessLocation(user, id) ? id : null;
}

async function requireQa(ctx: QueryCtx | MutationCtx, locationId?: Id<"locations">) {
  const user = await getCurrentUser(ctx);
  if (!user) fail("UNAUTHENTICATED", "Please sign in");
  if (!(await can(ctx, user, "quality_assurance", "edit"))) fail("FORBIDDEN", "Only leadership and nursing can use quality assurance");
  const loc = resolveLocation(user, locationId);
  if (!loc) fail("BAD_REQUEST", "Choose a location");
  return { user, locationId: loc };
}

async function quarterIncidents(ctx: QueryCtx, locationId: Id<"locations">, q: Quarter) {
  const { start, end } = quarterRange(q);
  return ctx.db
    .query("incidents")
    .withIndex("by_location_and_date", (x) => x.eq("locationId", locationId).gte("incidentDate", start).lte("incidentDate", `${end}\uffff`))
    .take(500);
}

/** Last four quarters with review and committee status, plus grievance counts. */
export const overview = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "quality_assurance", "edit"))) return null;
    const locationId = resolveLocation(user, args.locationId);
    if (!locationId) return { locationId: null, quarters: [], openGrievances: 0, overdueGrievances: 0, canSign: false };
    const now = today();
    const quarters = await Promise.all(recentQuarters(now, 4).map(async (q) => {
      const review = await ctx.db.query("incident_reviews")
        .withIndex("by_location_and_quarter", (x) => x.eq("locationId", locationId).eq("quarter", q)).first();
      const meetings = await ctx.db.query("qa_meetings")
        .withIndex("by_location_and_quarter", (x) => x.eq("locationId", locationId).eq("quarter", q)).take(10);
      const incidents = await quarterIncidents(ctx, locationId, q);
      return {
        quarter: q,
        ...quarterRange(q),
        incidents: incidents.length,
        medicationErrors: incidents.filter((i) => i.incidentType === "medication_error").length,
        reviewStatus: reviewStatus(q, now, !!review),
        reviewSignedBy: review?.signedByName ?? null,
        meetings: meetings.length,
        meetingStatus: meetingStatus(q, now, meetings.length > 0),
      };
    }));
    const open = await ctx.db.query("grievances")
      .withIndex("by_location_and_status", (x) => x.eq("locationId", locationId).eq("status", "open")).take(100);
    const investigating = await ctx.db.query("grievances")
      .withIndex("by_location_and_status", (x) => x.eq("locationId", locationId).eq("status", "investigating")).take(100);
    const unresolved = [...open, ...investigating];
    return {
      locationId,
      quarters,
      openGrievances: unresolved.length,
      overdueGrievances: unresolved.filter((g) => isGrievanceOverdue(g, now)).length,
      canSign: await can(ctx, user, "quality_assurance", "manage"),
    };
  },
});

/** Everything the administrator needs to review one quarter. */
export const quarterDetail = query({
  args: { locationId: v.optional(v.id("locations")), quarter: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !isQuarter(args.quarter) || !(await can(ctx, user, "quality_assurance", "edit"))) return null;
    const locationId = resolveLocation(user, args.locationId);
    if (!locationId) return null;
    const incidents = await quarterIncidents(ctx, locationId, args.quarter);
    const rows = await Promise.all(incidents.map(async (i) => {
      const actions = await ctx.db.query("incidentActions").withIndex("by_incident", (x) => x.eq("incidentId", i._id)).take(50);
      return { incident: i, actions };
    }));
    const review = await ctx.db.query("incident_reviews")
      .withIndex("by_location_and_quarter", (x) => x.eq("locationId", locationId).eq("quarter", args.quarter)).first();
    return {
      quarter: args.quarter,
      ...quarterRange(args.quarter),
      status: reviewStatus(args.quarter, today(), !!review),
      summary: summarizeQuarter(incidents, rows.flatMap((r) => r.actions)),
      review,
      incidents: rows
        .map(({ incident: i, actions }) => ({
          _id: i._id,
          incidentDate: i.incidentDate,
          typeLabel: INCIDENT_TYPE_LABELS[i.incidentType],
          incidentType: i.incidentType,
          severity: i.severity,
          residentName: i.residentName ?? "Facility",
          description: i.description,
          signedOff: !!i.signedOffAt,
          stateReportable: !!STATE_REPORTABLE[i.incidentType],
          openActions: actions.filter((a) => !a.done).length,
          actions: actions.map((a) => ({ description: a.description, done: a.done })),
        }))
        .sort((a, b) => a.incidentDate.localeCompare(b.incidentDate)),
      canSign: await can(ctx, user, "quality_assurance", "manage"),
    };
  },
});

export const signReview = mutation({
  args: {
    locationId: v.optional(v.id("locations")),
    quarter: v.string(),
    findings: v.string(),
    correctiveActions: v.string(),
  },
  handler: async (ctx, args) => {
    const { user, locationId } = await requireQa(ctx, args.locationId);
    if (!(await can(ctx, user, "quality_assurance", "manage"))) fail("FORBIDDEN", "Only the administrator can sign the quarterly review");
    if (!isQuarter(args.quarter)) fail("BAD_REQUEST", "Unknown quarter");
    if (args.quarter > quarterOf(today())) fail("BAD_REQUEST", "That quarter has not started");
    if (!args.findings.trim()) fail("BAD_REQUEST", "Summarize what the review found");
    if (!args.correctiveActions.trim()) fail("BAD_REQUEST", "Record the corrective actions, or write that none were needed");
    const existing = await ctx.db.query("incident_reviews")
      .withIndex("by_location_and_quarter", (x) => x.eq("locationId", locationId).eq("quarter", args.quarter)).first();
    if (existing) fail("CONFLICT", `${args.quarter} was already signed by ${existing.signedByName}`);
    const incidents = await quarterIncidents(ctx, locationId, args.quarter);
    const name = user.name ?? "Administrator";
    const id = await ctx.db.insert("incident_reviews", {
      locationId,
      quarter: args.quarter,
      totalIncidents: incidents.length,
      medicationErrors: incidents.filter((i) => i.incidentType === "medication_error").length,
      findings: args.findings.trim(),
      correctiveActions: args.correctiveActions.trim(),
      signedById: user._id,
      signedByName: name,
      signedAt: new Date().toISOString(),
    });
    await logAction(ctx, {
      action: "qa.review_signed", resourceType: "incident_review", resourceId: id, resourceLabel: args.quarter,
      description: `Signed the ${args.quarter} incident review (${incidents.length} incidents)`,
    });
    return id;
  },
});

// ─── QA committee meetings ────────────────────────────────────────────────────

export const listMeetings = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "quality_assurance", "edit"))) return null;
    const locationId = resolveLocation(user, args.locationId);
    if (!locationId) return [];
    return ctx.db.query("qa_meetings")
      .withIndex("by_location_and_date", (x) => x.eq("locationId", locationId))
      .order("desc")
      .take(40);
  },
});

export const recordMeeting = mutation({
  args: {
    locationId: v.optional(v.id("locations")),
    meetingDate: v.string(),
    administratorName: v.string(),
    healthProfessionalName: v.string(),
    healthProfessionalTitle: v.optional(v.string()),
    otherAttendees: v.optional(v.string()),
    topics: v.string(),
    actionItems: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user, locationId } = await requireQa(ctx, args.locationId);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.meetingDate)) fail("BAD_REQUEST", "Pick the meeting date");
    if (args.meetingDate > today()) fail("BAD_REQUEST", "Log meetings after they happen");
    const problem = meetingProblem(args);
    if (problem) fail("BAD_REQUEST", problem);
    const { locationId: _l, ...fields } = args;
    const id = await ctx.db.insert("qa_meetings", {
      ...fields,
      administratorName: args.administratorName.trim(),
      healthProfessionalName: args.healthProfessionalName.trim(),
      topics: args.topics.trim(),
      locationId,
      quarter: quarterOf(args.meetingDate),
      recordedById: user._id,
      recordedByName: user.name ?? "Staff",
    });
    await logAction(ctx, {
      action: "qa.meeting_recorded", resourceType: "qa_meeting", resourceId: id, resourceLabel: args.meetingDate,
      description: `Logged the QA committee meeting on ${args.meetingDate}`,
    });
    return id;
  },
});

export const removeMeeting = mutation({
  args: { id: v.id("qa_meetings") },
  handler: async (ctx, args) => {
    const meeting = await ctx.db.get(args.id);
    if (!meeting) fail("NOT_FOUND", "Meeting not found");
    const { user } = await requireQa(ctx, meeting.locationId);
    if (!(await can(ctx, user, "quality_assurance", "manage"))) fail("FORBIDDEN", "Only the administrator can delete a meeting record");
    await ctx.db.delete(args.id);
    await logAction(ctx, {
      action: "qa.meeting_deleted", resourceType: "qa_meeting", resourceId: args.id, resourceLabel: meeting.meetingDate,
      description: `Deleted the QA committee meeting from ${meeting.meetingDate}`,
      before: { topics: meeting.topics, administratorName: meeting.administratorName },
    });
  },
});
