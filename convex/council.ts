import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { opsMutation as mutation, opsQuery as query } from "./residentServer";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { logAction } from "./auditLog.ts";
import { fail } from "./maintenanceAccess.ts";
import { requireScope, staffScope } from "./frontDeskAccess.ts";
import { can } from "./permissionGuard.ts";
import { isFeatureOn, requireFeature } from "./featureGuard.ts";
import {
  CATEGORY_LABELS, MAX_CONCERNS_PER_MEETING, MAX_OPEN_CONCERNS, carryForward, grievanceCategory,
  isDay, validateConcern, validateMeeting, validateMinutes, validateResponse,
} from "./councilLogic.ts";

const MAX_STAFF = 500;
const MAX_ATTENDEES = 500;
const FEATURE = "resident_council";

const categoryValidator = v.union(
  v.literal("care"), v.literal("staff"), v.literal("dining"), v.literal("housekeeping"),
  v.literal("billing"), v.literal("rights"), v.literal("safety"), v.literal("activities"), v.literal("other"),
);
const concernStatusValidator = v.union(v.literal("open"), v.literal("in_progress"), v.literal("resolved"));

const trimmed = (s: string | undefined) => (s?.trim() ? s.trim() : undefined);
const staffName = (u: Doc<"users">) => u.name ?? u.email ?? "Staff";
const canManage = (ctx: QueryCtx | MutationCtx, u: Doc<"users">) => can(ctx, u, "resident_council", "manage");

/** Open and in-progress concerns for a community, bounded. */
async function unresolvedConcerns(ctx: QueryCtx, locationId: Id<"locations">) {
  const [open, working] = await Promise.all(
    (["open", "in_progress"] as const).map((status) =>
      ctx.db.query("council_concerns")
        .withIndex("by_location_and_status_and_meetingDate", (q) => q.eq("locationId", locationId).eq("status", status))
        .take(MAX_OPEN_CONCERNS)),
  );
  return [...open, ...working];
}

async function requireManager(ctx: MutationCtx, locationId?: Id<"locations">) {
  const scope = await requireScope(ctx, locationId);
  await requireFeature(ctx, scope.locationId, FEATURE);
  if (!(await canManage(ctx, scope.user))) fail("FORBIDDEN", "Your role can't manage resident council records");
  return scope;
}

async function loadMeeting(ctx: MutationCtx, id: Id<"council_meetings">) {
  const meeting = await ctx.db.get("council_meetings", id);
  if (!meeting) return fail("NOT_FOUND", "Meeting not found");
  return meeting;
}

async function loadConcern(ctx: MutationCtx, id: Id<"council_concerns">) {
  const concern = await ctx.db.get("council_concerns", id);
  if (!concern) return fail("NOT_FOUND", "Concern not found");
  return concern;
}

/** The owner must be staff at the same community. */
async function resolveOwner(ctx: MutationCtx, locationId: Id<"locations">, ownerId: Id<"users"> | undefined) {
  if (!ownerId) return { ownerId: undefined, ownerName: undefined };
  const owner = await ctx.db.get("users", ownerId);
  if (!owner || !owner.role || (owner.locationId !== locationId && owner.role !== "corporate")) {
    fail("BAD_REQUEST", "Pick a staff member from this community");
  }
  return { ownerId: owner!._id, ownerName: staffName(owner!) };
}

const clip = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

// ─── Queries ─────────────────────────────────────────────────────────────────

/** Header data: community, permissions, staff to assign, and every unresolved concern. */
export const board = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const scope = await staffScope(ctx, args.locationId);
    if (!scope) return null;
    const { locationId, user } = scope;
    if (!(await isFeatureOn(ctx, locationId, FEATURE))) return null;
    const [location, concerns, staff] = await Promise.all([
      ctx.db.get("locations", locationId),
      unresolvedConcerns(ctx, locationId),
      ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(MAX_STAFF),
    ]);
    return {
      locationId,
      locationName: location?.name ?? "",
      canManage: await canManage(ctx, user),
      meId: user._id,
      openConcerns: concerns.sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999")),
      staff: staff
        .filter((s) => !!s.role)
        .map((s) => ({ _id: s._id, name: staffName(s) }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  },
});

/** All meetings for the community, newest date first (upcoming ones on top). */
export const meetings = query({
  args: { locationId: v.optional(v.id("locations")), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const scope = await staffScope(ctx, args.locationId);
    if (!scope) return { page: [], isDone: true, continueCursor: "" };
    if (!(await isFeatureOn(ctx, scope.locationId, FEATURE))) return { page: [], isDone: true, continueCursor: "" };
    const result = await ctx.db.query("council_meetings")
      .withIndex("by_location_and_date", (q) => q.eq("locationId", scope.locationId))
      .order("desc")
      .paginate(args.paginationOpts);
    return {
      ...result,
      page: result.page.map((m) => ({
        _id: m._id, meetingDate: m.meetingDate, startTime: m.startTime, place: m.place, status: m.status,
        attendeeCount: m.attendeeLeadIds.length, hasMinutes: !!m.minutes,
      })),
    };
  },
});

/** One meeting with its attendees, the concerns raised in it, and old business carried in. */
export const meeting = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("council_meetings", args.id);
    if (!id) return null;
    const meeting = await ctx.db.get("council_meetings", id);
    if (!meeting) return null;
    const scope = await staffScope(ctx, meeting.locationId);
    if (!scope) return null;
    if (!(await isFeatureOn(ctx, meeting.locationId, FEATURE))) return null;
    const [concerns, attendees] = await Promise.all([
      ctx.db.query("council_concerns").withIndex("by_meeting", (q) => q.eq("meetingId", id)).take(MAX_CONCERNS_PER_MEETING),
      Promise.all(meeting.attendeeLeadIds.map((leadId) => ctx.db.get("leads", leadId))),
    ]);

    // Once minutes are recorded the old business is frozen; before that it's live.
    const oldBusiness = meeting.oldBusinessIds
      ? (await Promise.all(meeting.oldBusinessIds.map((cid) => ctx.db.get("council_concerns", cid))))
        .filter((c): c is Doc<"council_concerns"> => c !== null)
      : carryForward(await unresolvedConcerns(ctx, meeting.locationId), meeting);

    return {
      meeting,
      attendees: attendees
        .filter((a): a is Doc<"leads"> => a !== null)
        .map((a) => ({ _id: a._id, name: `${a.firstName} ${a.lastName}`.trim() })),
      concerns,
      oldBusiness,
    };
  },
});

// ─── Meeting mutations ───────────────────────────────────────────────────────

const meetingFields = {
  meetingDate: v.string(),
  startTime: v.optional(v.string()),
  place: v.optional(v.string()),
  agenda: v.optional(v.string()),
};

export const schedule = mutation({
  args: { locationId: v.optional(v.id("locations")), ...meetingFields },
  handler: async (ctx, args) => {
    const { user, locationId } = await requireManager(ctx, args.locationId);
    const problem = validateMeeting(args);
    if (problem) fail("BAD_REQUEST", problem);
    const id = await ctx.db.insert("council_meetings", {
      locationId,
      meetingDate: args.meetingDate,
      startTime: trimmed(args.startTime),
      place: trimmed(args.place),
      agenda: trimmed(args.agenda),
      status: "scheduled",
      attendeeLeadIds: [],
      createdById: user._id,
      createdByName: staffName(user),
    });
    await logAction(ctx, {
      action: "create", resourceType: "council_meeting", resourceId: id, resourceLabel: `Council meeting ${args.meetingDate}`,
      description: `Scheduled a resident council meeting for ${args.meetingDate}`,
    });
    return id;
  },
});

export const updateDetails = mutation({
  args: { id: v.id("council_meetings"), ...meetingFields },
  handler: async (ctx, args) => {
    const meeting = await loadMeeting(ctx, args.id);
    await requireManager(ctx, meeting.locationId);
    const problem = validateMeeting(args);
    if (problem) fail("BAD_REQUEST", problem);
    await ctx.db.patch("council_meetings", meeting._id, {
      meetingDate: args.meetingDate,
      startTime: trimmed(args.startTime),
      place: trimmed(args.place),
      agenda: trimmed(args.agenda),
    });
    // Keep the date copy on its concerns in step, so carry-forward stays right.
    if (args.meetingDate !== meeting.meetingDate) {
      const concerns = await ctx.db.query("council_concerns")
        .withIndex("by_meeting", (q) => q.eq("meetingId", meeting._id)).take(MAX_CONCERNS_PER_MEETING);
      for (const c of concerns) await ctx.db.patch("council_concerns", c._id, { meetingDate: args.meetingDate });
    }
    await logAction(ctx, {
      action: "update", resourceType: "council_meeting", resourceId: meeting._id, resourceLabel: `Council meeting ${args.meetingDate}`,
      description: "Updated resident council meeting details",
      before: { meetingDate: meeting.meetingDate }, after: { meetingDate: args.meetingDate },
    });
    return null;
  },
});

/** Records who came and what was discussed; freezes the old business list. */
export const recordMinutes = mutation({
  args: {
    id: v.id("council_meetings"),
    today: v.string(),
    attendeeLeadIds: v.array(v.id("leads")),
    otherAttendees: v.optional(v.string()),
    minutes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const meeting = await loadMeeting(ctx, args.id);
    const { user } = await requireManager(ctx, meeting.locationId);
    if (!isDay(args.today)) fail("BAD_REQUEST", "Invalid date");
    if (meeting.status === "cancelled") fail("BAD_REQUEST", "This meeting was cancelled");
    const ids = [...new Set(args.attendeeLeadIds)];
    if (ids.length > MAX_ATTENDEES) fail("BAD_REQUEST", "Too many attendees");
    const problem = validateMinutes({ ...args, meetingDate: meeting.meetingDate, attendeeCount: ids.length });
    if (problem) fail("BAD_REQUEST", problem);
    const leads = await Promise.all(ids.map((leadId) => ctx.db.get("leads", leadId)));
    if (leads.some((l) => !l || l.locationId !== meeting.locationId)) fail("BAD_REQUEST", "Pick residents from this community");

    const oldBusinessIds = meeting.oldBusinessIds
      ?? carryForward(await unresolvedConcerns(ctx, meeting.locationId), meeting).map((c) => c._id);
    await ctx.db.patch("council_meetings", meeting._id, {
      status: "held",
      attendeeLeadIds: ids,
      otherAttendees: trimmed(args.otherAttendees),
      minutes: trimmed(args.minutes),
      oldBusinessIds,
      recordedAt: new Date().toISOString(),
      recordedByName: staffName(user),
    });
    await logAction(ctx, {
      action: "update", resourceType: "council_meeting", resourceId: meeting._id, resourceLabel: `Council meeting ${meeting.meetingDate}`,
      description: `Recorded minutes (${ids.length} residents attended)`,
    });
    return null;
  },
});

export const cancel = mutation({
  args: { id: v.id("council_meetings") },
  handler: async (ctx, args) => {
    const meeting = await loadMeeting(ctx, args.id);
    await requireManager(ctx, meeting.locationId);
    if (meeting.status === "held") fail("BAD_REQUEST", "Minutes are already recorded for this meeting");
    await ctx.db.patch("council_meetings", meeting._id, { status: "cancelled" });
    await logAction(ctx, {
      action: "update", resourceType: "council_meeting", resourceId: meeting._id, resourceLabel: `Council meeting ${meeting.meetingDate}`,
      description: "Cancelled a resident council meeting",
    });
    return null;
  },
});

/** Deletes a meeting and its concerns. Grievances and tasks made from them are kept. */
export const remove = mutation({
  args: { id: v.id("council_meetings") },
  handler: async (ctx, args) => {
    const meeting = await loadMeeting(ctx, args.id);
    const { user } = await requireManager(ctx, meeting.locationId);
    if (user.role !== "corporate" && user.role !== "admin") fail("FORBIDDEN", "Only administrators can delete meetings");
    const concerns = await ctx.db.query("council_concerns")
      .withIndex("by_meeting", (q) => q.eq("meetingId", meeting._id)).take(MAX_CONCERNS_PER_MEETING);
    for (const c of concerns) await ctx.db.delete("council_concerns", c._id);
    await ctx.db.delete("council_meetings", meeting._id);
    await logAction(ctx, {
      action: "delete", resourceType: "council_meeting", resourceId: meeting._id, resourceLabel: `Council meeting ${meeting.meetingDate}`,
      description: `Deleted the ${meeting.meetingDate} council meeting and ${concerns.length} concerns`,
      before: { meetingDate: meeting.meetingDate, status: meeting.status, minutes: meeting.minutes ?? null },
    });
    return null;
  },
});

// ─── Concern mutations ───────────────────────────────────────────────────────

export const addConcern = mutation({
  args: {
    meetingId: v.id("council_meetings"),
    concern: v.string(),
    category: categoryValidator,
    raisedByName: v.optional(v.string()),
    ownerId: v.optional(v.id("users")),
    dueDate: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const meeting = await loadMeeting(ctx, args.meetingId);
    const { user, locationId } = await requireManager(ctx, meeting.locationId);
    if (meeting.status === "cancelled") fail("BAD_REQUEST", "This meeting was cancelled");
    const problem = validateConcern(args);
    if (problem) fail("BAD_REQUEST", problem);
    const existing = await ctx.db.query("council_concerns")
      .withIndex("by_meeting", (q) => q.eq("meetingId", meeting._id)).take(MAX_CONCERNS_PER_MEETING);
    if (existing.length >= MAX_CONCERNS_PER_MEETING) fail("BAD_REQUEST", "This meeting has the most concerns allowed");
    const owner = await resolveOwner(ctx, locationId, args.ownerId);
    const id = await ctx.db.insert("council_concerns", {
      locationId,
      meetingId: meeting._id,
      meetingDate: meeting.meetingDate,
      concern: args.concern.trim(),
      category: args.category,
      raisedByName: trimmed(args.raisedByName),
      status: "open",
      ...owner,
      dueDate: trimmed(args.dueDate),
      createdById: user._id,
      createdByName: staffName(user),
    });
    await logAction(ctx, {
      action: "create", resourceType: "council_concern", resourceId: id, resourceLabel: clip(args.concern.trim()),
      description: `Logged a ${CATEGORY_LABELS[args.category].toLowerCase()} concern at the ${meeting.meetingDate} council meeting`,
    });
    return id;
  },
});

/** Owner, due date, status and the follow-up response. The owner can update their own. */
export const updateConcern = mutation({
  args: {
    id: v.id("council_concerns"),
    ownerId: v.optional(v.id("users")),
    dueDate: v.optional(v.string()),
    status: concernStatusValidator,
    response: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const concern = await loadConcern(ctx, args.id);
    const { user, locationId } = await requireScope(ctx, concern.locationId);
    await requireFeature(ctx, locationId, FEATURE);
    const isOwner = concern.ownerId === user._id;
    const isManager = await canManage(ctx, user);
    if (!isManager && !isOwner) fail("FORBIDDEN", "Only the owner or council managers can update this concern");
    // Owners who aren't managers can answer but not hand the concern to someone else.
    if (!isManager && (args.ownerId !== concern.ownerId || (args.dueDate ?? undefined) !== concern.dueDate)) {
      fail("FORBIDDEN", "Only council managers can change the owner or due date");
    }
    if (args.dueDate && !isDay(args.dueDate)) fail("BAD_REQUEST", "Pick a valid due date");
    const problem = validateResponse(args);
    if (problem) fail("BAD_REQUEST", problem);
    const owner = await resolveOwner(ctx, locationId, args.ownerId);
    const response = trimmed(args.response);
    const answered = response !== undefined && response !== concern.response;
    await ctx.db.patch("council_concerns", concern._id, {
      ...owner,
      dueDate: trimmed(args.dueDate),
      status: args.status,
      response,
      respondedAt: answered ? new Date().toISOString() : response ? concern.respondedAt : undefined,
      respondedByName: answered ? staffName(user) : response ? concern.respondedByName : undefined,
    });
    await logAction(ctx, {
      action: "update", resourceType: "council_concern", resourceId: concern._id, resourceLabel: clip(concern.concern),
      description: args.status === concern.status ? "Updated a council concern" : `Moved a council concern to ${args.status.replace("_", " ")}`,
      before: { status: concern.status, ownerName: concern.ownerName ?? null, dueDate: concern.dueDate ?? null },
      after: { status: args.status, ownerName: owner.ownerName ?? null, dueDate: trimmed(args.dueDate) ?? null },
    });
    return null;
  },
});

/** Files the concern in the grievance log so leadership works it there too. */
export const toGrievance = mutation({
  args: { id: v.id("council_concerns") },
  handler: async (ctx, args) => {
    const concern = await loadConcern(ctx, args.id);
    const { user } = await requireManager(ctx, concern.locationId);
    if (concern.grievanceId) fail("CONFLICT", "This concern is already in the grievance log");
    const grievanceId = await ctx.db.insert("grievances", {
      locationId: concern.locationId,
      filedByName: concern.raisedByName ?? "Resident council",
      filedByRelation: "resident",
      receivedDate: concern.meetingDate,
      category: grievanceCategory(concern.category),
      description: `Raised at the ${concern.meetingDate} resident council meeting: ${concern.concern}`,
      status: "open",
      createdById: user._id,
      createdByName: staffName(user),
    });
    await ctx.db.patch("council_concerns", concern._id, { grievanceId });
    await logAction(ctx, {
      action: "grievance.create", resourceType: "grievance", resourceId: grievanceId, resourceLabel: concern.raisedByName ?? "Resident council",
      description: `Filed a grievance from a council concern: ${clip(concern.concern)}`,
    });
    return grievanceId;
  },
});

/** Creates a task for the owner, due on the concern's due date. */
export const toTask = mutation({
  args: { id: v.id("council_concerns") },
  handler: async (ctx, args) => {
    const concern = await loadConcern(ctx, args.id);
    const { user } = await requireManager(ctx, concern.locationId);
    if (concern.taskId) fail("CONFLICT", "A task already exists for this concern");
    const taskId = await ctx.db.insert("tasks", {
      title: `Council concern: ${clip(concern.concern, 80)}`,
      description: `Raised at the ${concern.meetingDate} resident council meeting${concern.raisedByName ? ` by ${concern.raisedByName}` : ""}.\n\n${concern.concern}\n\nRecord the follow-up response on the Resident Council page.`,
      status: "todo",
      priority: "normal",
      dueDate: concern.dueDate,
      assignedTo: concern.ownerId,
      createdBy: user._id,
    });
    await ctx.db.patch("council_concerns", concern._id, { taskId });
    await logAction(ctx, {
      action: "create", resourceType: "task", resourceId: taskId, resourceLabel: clip(concern.concern),
      description: `Created a task from a council concern${concern.ownerName ? ` for ${concern.ownerName}` : ""}`,
    });
    return taskId;
  },
});

export const removeConcern = mutation({
  args: { id: v.id("council_concerns") },
  handler: async (ctx, args) => {
    const concern = await loadConcern(ctx, args.id);
    await requireManager(ctx, concern.locationId);
    await ctx.db.delete("council_concerns", concern._id);
    await logAction(ctx, {
      action: "delete", resourceType: "council_concern", resourceId: concern._id, resourceLabel: clip(concern.concern),
      description: "Deleted a council concern", before: { concern: concern.concern, status: concern.status },
    });
    return null;
  },
});
