import { v, ConvexError } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { isCorporate, canAccessLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { requireAuth, canAccessIncidents, canAccessIncident } from "./incidents.ts";
import {
  ROOT_CAUSE_CATEGORIES,
  daysAgo,
  investigationSteps,
  signOffBlockers,
  summarizeFalls,
} from "./incidentLogic.ts";

import { can } from "./permissionGuard.ts";

async function loadIncident(ctx: QueryCtx | MutationCtx, user: Doc<"users">, id: Id<"incidents">) {
  if (!(await canAccessIncidents(ctx, user))) throw new ConvexError({ message: "Not authorized", code: "FORBIDDEN" });
  const incident = await ctx.db.get(id);
  if (!incident) throw new ConvexError({ message: "Incident not found", code: "NOT_FOUND" });
  if (!canAccessIncident(user, incident)) {
    throw new ConvexError({ message: "Not authorized for this location", code: "FORBIDDEN" });
  }
  return incident;
}

function listActions(ctx: QueryCtx | MutationCtx, incidentId: Id<"incidents">) {
  return ctx.db.query("incidentActions").withIndex("by_incident", (q) => q.eq("incidentId", incidentId)).take(50);
}

function label(incident: Doc<"incidents">) {
  return incident.residentName ?? "Facility";
}

// A signed-off investigation is locked until a director reopens it
function assertNotSignedOff(incident: Doc<"incidents">) {
  if (incident.signedOffAt) {
    throw new ConvexError({ message: "This investigation is signed off. Reopen it to make changes.", code: "CONFLICT" });
  }
}

export const get = query({
  args: { id: v.id("incidents") },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    const incident = await loadIncident(ctx, user, args.id);
    const actions = await listActions(ctx, incident._id);
    const staff = incident.locationId
      ? await ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", incident.locationId)).take(200)
      : [];
    const staffOptions = staff
      .filter((u) => u.isActive !== false && u.name)
      .map((u) => ({ _id: u._id, name: u.name ?? "Staff" }));
    if (!staffOptions.some((s) => s._id === user._id)) staffOptions.unshift({ _id: user._id, name: user.name ?? "Me" });
    const names = new Map(staffOptions.map((s) => [s._id as string, s.name]));
    const nameOf = async (id?: Id<"users">) => {
      if (!id) return null;
      return names.get(id) ?? (await ctx.db.get(id))?.name ?? null;
    };

    const today = new Date().toISOString().slice(0, 10);
    return {
      incident,
      actions: await Promise.all(
        actions.map(async (a) => ({
          ...a,
          ownerName: await nameOf(a.ownerId),
          overdue: !a.done && !!a.dueDate && a.dueDate < today,
        })),
      ),
      staffOptions: staffOptions.sort((a, b) => a.name.localeCompare(b.name)),
      signedOffByName: await nameOf(incident.signedOffBy),
      progress: investigationSteps(incident, actions),
      blockers: signOffBlockers(incident, actions),
      canSignOff: await can(ctx, user, "incidents", "manage"),
      notes: await ctx.db.query("incident_investigation_notes")
        .withIndex("by_incident_and_logged", (q) => q.eq("incidentId", incident._id)).order("desc").take(100),
    };
  },
});

/** Dated entry in the investigation log (who was interviewed, what was found). Entries are never edited. */
export const addNote = mutation({
  args: { id: v.id("incidents"), note: v.string() },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    const incident = await loadIncident(ctx, user, args.id);
    assertNotSignedOff(incident);
    const note = args.note.trim().slice(0, 4000);
    if (!note) throw new ConvexError({ message: "Write the log entry", code: "BAD_REQUEST" });
    const loggedAt = new Date().toISOString();
    await ctx.db.insert("incident_investigation_notes", {
      incidentId: incident._id, locationId: incident.locationId, loggedAt, note, authorId: user._id, authorName: user.name ?? "Staff",
    });
    await logAction(ctx, {
      action: "incident.investigation_note", resourceType: "incident", resourceId: incident._id, resourceLabel: label(incident),
      description: `Investigation log entry: ${note.slice(0, 120)}`, leadId: incident.leadId,
    });
    return null;
  },
});

export const recordNotification = mutation({
  args: {
    id: v.id("incidents"),
    who: v.union(v.literal("family"), v.literal("physician")),
    notifiedAt: v.string(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    const incident = await loadIncident(ctx, user, args.id);
    assertNotSignedOff(incident);
    if (Number.isNaN(Date.parse(args.notifiedAt))) {
      throw new ConvexError({ message: "Invalid notification time", code: "BAD_REQUEST" });
    }
    const note = args.note?.trim() || undefined;
    // Keep the original checkboxes in sync so older views stay accurate
    await ctx.db.patch(
      args.id,
      args.who === "family"
        ? { familyNotified: true, familyNotifiedAt: args.notifiedAt, familyNotifiedNote: note, updatedBy: user._id }
        : { physicianNotified: true, physicianNotifiedAt: args.notifiedAt, physicianNotifiedNote: note, updatedBy: user._id },
    );
    await logAction(ctx, {
      action: "incident.notification", resourceType: "incident", resourceId: args.id, resourceLabel: label(incident),
      description: `Recorded ${args.who} notification for incident on ${incident.incidentDate}`,
      after: { who: args.who, notifiedAt: args.notifiedAt, note: note ?? null }, leadId: incident.leadId,
    });
  },
});

export const clearNotification = mutation({
  args: { id: v.id("incidents"), who: v.union(v.literal("family"), v.literal("physician")) },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    const incident = await loadIncident(ctx, user, args.id);
    assertNotSignedOff(incident);
    await ctx.db.patch(
      args.id,
      args.who === "family"
        ? { familyNotified: false, familyNotifiedAt: undefined, familyNotifiedNote: undefined, updatedBy: user._id }
        : { physicianNotified: false, physicianNotifiedAt: undefined, physicianNotifiedNote: undefined, updatedBy: user._id },
    );
  },
});

export const setRootCause = mutation({
  args: { id: v.id("incidents"), category: v.optional(v.string()), rootCause: v.string() },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    const incident = await loadIncident(ctx, user, args.id);
    assertNotSignedOff(incident);
    if (args.category && !(args.category in ROOT_CAUSE_CATEGORIES)) {
      throw new ConvexError({ message: "Unknown root cause category", code: "BAD_REQUEST" });
    }
    const rootCause = args.rootCause.trim();
    await ctx.db.patch(args.id, {
      rootCauseCategory: args.category,
      rootCause: rootCause || undefined,
      // Starting the investigation moves a fresh report into review
      status: incident.status === "open" && rootCause ? "under_review" : incident.status,
      updatedBy: user._id,
    });
    await logAction(ctx, {
      action: "incident.root_cause", resourceType: "incident", resourceId: args.id, resourceLabel: label(incident),
      description: `Updated root cause for incident on ${incident.incidentDate}`,
      before: { rootCause: incident.rootCause ?? null }, after: { category: args.category ?? null, rootCause }, leadId: incident.leadId,
    });
  },
});

export const addAction = mutation({
  args: {
    incidentId: v.id("incidents"),
    description: v.string(),
    ownerId: v.optional(v.id("users")),
    dueDate: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    const incident = await loadIncident(ctx, user, args.incidentId);
    assertNotSignedOff(incident);
    const description = args.description.trim();
    if (!description) throw new ConvexError({ message: "Describe the action", code: "BAD_REQUEST" });
    if (args.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(args.dueDate)) {
      throw new ConvexError({ message: "Invalid due date", code: "BAD_REQUEST" });
    }
    if (args.ownerId) {
      const owner = await ctx.db.get(args.ownerId);
      if (!owner || !canAccessLocation(owner, incident.locationId) && !isCorporate(owner)) {
        throw new ConvexError({ message: "Owner must work at this location", code: "BAD_REQUEST" });
      }
    }
    const id = await ctx.db.insert("incidentActions", {
      incidentId: args.incidentId,
      locationId: incident.locationId,
      description,
      ownerId: args.ownerId,
      dueDate: args.dueDate,
      done: false,
      createdBy: user._id,
    });
    if (incident.status === "open") await ctx.db.patch(incident._id, { status: "under_review", updatedBy: user._id });
    await logAction(ctx, {
      action: "incident.action_add", resourceType: "incident", resourceId: args.incidentId, resourceLabel: label(incident),
      description: `Added corrective action: ${description}`, after: { dueDate: args.dueDate ?? null }, leadId: incident.leadId,
    });
    return id;
  },
});

async function loadAction(ctx: MutationCtx, user: Doc<"users">, id: Id<"incidentActions">) {
  const action = await ctx.db.get(id);
  if (!action) throw new ConvexError({ message: "Action not found", code: "NOT_FOUND" });
  const incident = await loadIncident(ctx, user, action.incidentId);
  assertNotSignedOff(incident);
  return { action, incident };
}

export const toggleAction = mutation({
  args: { id: v.id("incidentActions"), done: v.boolean() },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    const { action, incident } = await loadAction(ctx, user, args.id);
    await ctx.db.patch(args.id, args.done
      ? { done: true, completedAt: new Date().toISOString(), completedBy: user._id }
      : { done: false, completedAt: undefined, completedBy: undefined });
    await logAction(ctx, {
      action: "incident.action_toggle", resourceType: "incident", resourceId: action.incidentId, resourceLabel: label(incident),
      description: `${args.done ? "Completed" : "Reopened"} corrective action: ${action.description}`, leadId: incident.leadId,
    });
  },
});

export const removeAction = mutation({
  args: { id: v.id("incidentActions") },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    const { action, incident } = await loadAction(ctx, user, args.id);
    await ctx.db.delete(args.id);
    await logAction(ctx, {
      action: "incident.action_remove", resourceType: "incident", resourceId: action.incidentId, resourceLabel: label(incident),
      description: `Removed corrective action: ${action.description}`, leadId: incident.leadId,
    });
  },
});

export const signOff = mutation({
  args: { id: v.id("incidents"), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    if (!(await can(ctx, user, "incidents", "manage"))) {
      throw new ConvexError({ message: "Only a director can sign off investigations", code: "FORBIDDEN" });
    }
    const incident = await loadIncident(ctx, user, args.id);
    assertNotSignedOff(incident);
    const blockers = signOffBlockers(incident, await listActions(ctx, incident._id));
    if (blockers.length > 0) {
      throw new ConvexError({ message: `Not ready to sign off: ${blockers.join("; ")}`, code: "BAD_REQUEST" });
    }
    const now = new Date().toISOString();
    await ctx.db.patch(args.id, {
      signedOffBy: user._id,
      signedOffAt: now,
      signOffNote: args.note?.trim() || undefined,
      status: "closed",
      resolvedAt: now,
      updatedBy: user._id,
    });
    await logAction(ctx, {
      action: "incident.sign_off", resourceType: "incident", resourceId: args.id, resourceLabel: label(incident),
      description: `Signed off investigation for incident on ${incident.incidentDate}`,
      before: { status: incident.status }, after: { status: "closed", note: args.note ?? null }, leadId: incident.leadId,
    });
  },
});

export const reopen = mutation({
  args: { id: v.id("incidents") },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    if (!(await can(ctx, user, "incidents", "manage"))) {
      throw new ConvexError({ message: "Only a director can reopen investigations", code: "FORBIDDEN" });
    }
    const incident = await loadIncident(ctx, user, args.id);
    if (!incident.signedOffAt) return;
    await ctx.db.patch(args.id, {
      signedOffBy: undefined, signedOffAt: undefined, signOffNote: undefined,
      status: "under_review", resolvedAt: undefined, updatedBy: user._id,
    });
    await logAction(ctx, {
      action: "incident.reopen", resourceType: "incident", resourceId: args.id, resourceLabel: label(incident),
      description: `Reopened signed-off investigation for incident on ${incident.incidentDate}`, leadId: incident.leadId,
    });
  },
});

export const fallTrends = query({
  args: { days: v.number(), locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    if (!(await canAccessIncidents(ctx, user))) return null;
    const days = Math.min(Math.max(Math.round(args.days), 7), 365);
    const since = daysAgo(days);
    const falls = await ctx.db
      .query("incidents")
      .withIndex("by_type_and_date", (q) => q.eq("incidentType", "fall").gte("incidentDate", since))
      .take(2000);
    const visible = falls.filter(
      (f) => canAccessIncident(user, f) && (!isCorporate(user) || !args.locationId || f.locationId === args.locationId),
    );

    const summary = summarizeFalls(visible);
    // Corporate sees a per-location split; staff only ever see their own building
    const byLocation = new Map<string, number>();
    if (isCorporate(user)) {
      for (const f of visible) if (f.locationId) byLocation.set(f.locationId, (byLocation.get(f.locationId) ?? 0) + 1);
    }
    const locationCounts = await Promise.all(
      [...byLocation].map(async ([id, count]) => ({
        label: (await ctx.db.get(id as Id<"locations">))?.name ?? "Unknown",
        count,
      })),
    );
    return { ...summary, days, byLocation: locationCounts.sort((a, b) => b.count - a.count) };
  },
});
