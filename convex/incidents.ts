import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, isCorporate, canAccessLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { diffFields } from "./surveyLogic.ts";
import { pushUrgentToLocation } from "./pushIdentities.ts";
import { INCIDENT_LABELS, isUrgentIncident } from "./urgentAlerts.ts";
import {
  EMPTY_INCIDENT_COUNTS, UNRESOLVED, countIncidentStatuses, investigationSteps, overdueActionCount,
  type IncidentStatusCounts,
} from "./incidentLogic.ts";
import { incidentTypeValidator } from "./incidentTypes.ts";
import { can } from "./permissionGuard.ts";
import { abuseReportMissing, type AbuseReport } from "./abuseReportLogic.ts";
import { flagSignificantChange } from "./significantChangeFlag.ts";

// Unresolved incidents per status read for the summary counts
const MAX_UNRESOLVED = 1000;

export async function requireAuth(ctx: QueryCtx | MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  return user;
}

export function canAccessIncidents(ctx: QueryCtx | MutationCtx, user: Doc<"users">): Promise<boolean> {
  return can(ctx, user, "incidents", "edit");
}

// Incidents linked to a lead belong to that lead's location. Facility-wide incidents
// (no leadId) carry their own locationId, set explicitly at creation time.
export function canAccessIncident(user: Doc<"users">, incident: Doc<"incidents">): boolean {
  if (isCorporate(user)) return true;
  return canAccessLocation(user, incident.locationId);
}

const incidentFields = {
  leadId: v.optional(v.id("leads")),
  residentName: v.optional(v.string()),
  incidentType: incidentTypeValidator,
  severity: v.union(
    v.literal("low"),
    v.literal("moderate"),
    v.literal("high"),
    v.literal("critical"),
  ),
  status: v.union(
    v.literal("open"),
    v.literal("under_review"),
    v.literal("closed"),
  ),
  incidentDate: v.string(),
  incidentTime: v.optional(v.string()),
  location: v.optional(v.string()),
  description: v.string(),
  immediateAction: v.optional(v.string()),
  witnesses: v.optional(v.string()),
  injuryOccurred: v.optional(v.boolean()),
  injuryDescription: v.optional(v.string()),
  physicianNotified: v.optional(v.boolean()),
  familyNotified: v.optional(v.boolean()),
  followUpRequired: v.optional(v.boolean()),
  followUpNotes: v.optional(v.string()),
  resolvedAt: v.optional(v.string()),
  assignedTo: v.optional(v.id("users")),
  significantChange: v.optional(v.boolean()),
  apsReportNumber: v.optional(v.string()),
  apsReportedAt: v.optional(v.string()),
  apsReporterName: v.optional(v.string()),
  lawEnforcementAgency: v.optional(v.string()),
  lawEnforcementReportNumber: v.optional(v.string()),
};

type IncidentInput = { leadId?: Id<"leads">; incidentType: string; incidentDate: string; incidentTime?: string; description: string; immediateAction?: string } & AbuseReport;

function requireAbuseReport(args: AbuseReport) {
  const missing = abuseReportMissing(args, Date.now());
  if (missing.length > 0) {
    throw new ConvexError({ message: `Suspected abuse needs the APS report: ${missing.join(", ")}`, code: "BAD_REQUEST" });
  }
}

/** Open the significant-change log entry (24-hr family notice + reassessment task) for a flagged incident. */
async function flagFromIncident(ctx: MutationCtx, user: Doc<"users">, incidentId: Id<"incidents">, args: IncidentInput) {
  if (!args.leadId) throw new ConvexError({ message: "Pick the resident to flag a significant change", code: "BAD_REQUEST" });
  const lead = await ctx.db.get(args.leadId);
  if (!lead) throw new ConvexError({ message: "Resident not found", code: "NOT_FOUND" });
  const observed = new Date(`${args.incidentDate}T${args.incidentTime || "12:00"}`);
  const observedAt = Number.isNaN(observed.getTime()) || observed.getTime() > Date.now() ? new Date().toISOString() : observed.toISOString();
  const changeId = await flagSignificantChange(ctx, user, lead, {
    observedAt, observedDate: args.incidentDate,
    change: `${INCIDENT_LABELS[args.incidentType as keyof typeof INCIDENT_LABELS] ?? "Incident"}: ${args.description}`,
    intervention: args.immediateAction, source: "incident", sourceId: incidentId,
  });
  await ctx.db.patch(incidentId, { significantChangeId: changeId });
}

async function logAbuseReport(ctx: MutationCtx, incidentId: Id<"incidents">, args: IncidentInput & { residentName?: string }) {
  await logAction(ctx, {
    action: "incident.aps_report", resourceType: "incident", resourceId: incidentId, resourceLabel: args.residentName ?? "Facility",
    description: `APS report #${args.apsReportNumber} recorded by ${args.apsReporterName}${args.lawEnforcementAgency ? `; law enforcement ${args.lawEnforcementAgency} #${args.lawEnforcementReportNumber}` : ""}`,
    after: { apsReportNumber: args.apsReportNumber, apsReportedAt: args.apsReportedAt, apsReporterName: args.apsReporterName, lawEnforcementAgency: args.lawEnforcementAgency, lawEnforcementReportNumber: args.lawEnforcementReportNumber },
    leadId: args.leadId,
  });
}

// Resolve the locationId for a new/updated incident: from the linked lead if any,
// otherwise from the explicit arg (facility-wide incident), falling back to the
// caller's own location for non-corporate staff.
async function resolveLocationId(
  ctx: MutationCtx,
  user: Doc<"users">,
  args: { leadId?: Id<"leads">; locationId?: Id<"locations"> },
): Promise<Id<"locations"> | undefined> {
  if (args.leadId) {
    const lead = await ctx.db.get(args.leadId);
    return lead?.locationId;
  }
  if (args.locationId) return args.locationId;
  return user.locationId;
}

export const list = query({
  args: {
    status: v.optional(v.string()),
    incidentType: v.optional(v.string()),
    // Corporate can optionally filter down to a single location. Ignored for location staff.
    locationId: v.optional(v.id("locations")),
  },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    if (!(await canAccessIncidents(ctx, user))) return [];

    const all = await ctx.db.query("incidents").order("desc").collect();
    let filtered = all.filter((i) => canAccessIncident(user, i));
    if (isCorporate(user) && args.locationId) {
      filtered = filtered.filter((i) => i.locationId === args.locationId);
    }
    if (args.status === UNRESOLVED) filtered = filtered.filter((i) => i.status !== "closed");
    else if (args.status) filtered = filtered.filter((i) => i.status === args.status);
    if (args.incidentType) filtered = filtered.filter((i) => i.incidentType === args.incidentType);
    const today = new Date().toISOString().slice(0, 10);

    return Promise.all(
      filtered.map(async (incident) => {
        const assignee = incident.assignedTo ? await ctx.db.get(incident.assignedTo) : null;
        const creator = await ctx.db.get(incident.createdBy);
        const actions = await ctx.db
          .query("incidentActions")
          .withIndex("by_incident", (q) => q.eq("incidentId", incident._id))
          .take(50);
        const { completed, total } = investigationSteps(incident, actions);
        return {
          ...incident,
          assigneeName: assignee?.name ?? null,
          creatorName: creator?.name ?? null,
          investigation: { completed, total, overdueActions: overdueActionCount(actions, today) },
        };
      }),
    );
  },
});

/**
 * Open / under-review totals. The dashboard chip and the Incidents page summary both read this,
 * so they always agree. Only reads unresolved incidents through the status index.
 */
export const statusCounts = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args): Promise<IncidentStatusCounts> => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await canAccessIncidents(ctx, user))) return EMPTY_INCIDENT_COUNTS;
    const byStatus = (status: "open" | "under_review") =>
      ctx.db.query("incidents").withIndex("by_status", (q) => q.eq("status", status)).take(MAX_UNRESOLVED);
    const unresolved = (await Promise.all([byStatus("open"), byStatus("under_review")])).flat();
    const narrowTo = isCorporate(user) ? args.locationId : undefined;
    return countIncidentStatuses(
      unresolved.filter((i) => canAccessIncident(user, i) && (!narrowTo || i.locationId === narrowTo)),
    );
  },
});

export const listForLead = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    if (!(await canAccessIncidents(ctx, user))) return [];

    const incidents = await ctx.db
      .query("incidents")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .order("desc")
      .collect();

    return Promise.all(
      incidents
        .filter((i) => canAccessIncident(user, i))
        .map(async (incident) => {
          const assignee = incident.assignedTo ? await ctx.db.get(incident.assignedTo) : null;
          const creator = await ctx.db.get(incident.createdBy);
          return { ...incident, assigneeName: assignee?.name ?? null, creatorName: creator?.name ?? null };
        }),
    );
  },
});

export const create = mutation({
  args: { ...incidentFields, locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    if (!(await canAccessIncidents(ctx, user))) {
      throw new ConvexError({ message: "Not authorized", code: "FORBIDDEN" });
    }
    const locationId = await resolveLocationId(ctx, user, args);
    if (!locationId) {
      throw new ConvexError({ message: "A location is required for this incident", code: "BAD_REQUEST" });
    }
    requireAbuseReport(args);
    if (args.significantChange && !args.leadId) throw new ConvexError({ message: "Pick the resident to flag a significant change", code: "BAD_REQUEST" });
    const { locationId: _ignored, ...fields } = args;
    const now = new Date().toISOString();
    const id = await ctx.db.insert("incidents", {
      ...fields,
      locationId,
      createdBy: user._id,
      // Ticking the box on the report counts as notifying at the time of reporting
      familyNotifiedAt: args.familyNotified ? now : undefined,
      physicianNotifiedAt: args.physicianNotified ? now : undefined,
    });
    if (isUrgentIncident(args)) {
      await pushUrgentToLocation(ctx, locationId, {
        title: `Urgent: ${INCIDENT_LABELS[args.incidentType]} reported`,
        body: `${args.residentName ?? "Facility"} · ${args.severity} severity. Open the app for details.`,
        excludeUserId: user._id,
      });
    }
    await logAction(ctx, {
      action: "incident.create", resourceType: "incident", resourceId: id, resourceLabel: args.residentName ?? "Facility",
      description: `Reported ${args.severity} ${args.incidentType.replace("_", " ")} incident on ${args.incidentDate}`,
      after: { incidentType: args.incidentType, severity: args.severity, status: args.status }, leadId: args.leadId,
    });
    if (args.incidentType === "abuse_neglect") await logAbuseReport(ctx, id, args);
    if (args.significantChange) await flagFromIncident(ctx, user, id, args);
    return id;
  },
});

export const update = mutation({
  args: { id: v.id("incidents"), ...incidentFields },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    if (!(await canAccessIncidents(ctx, user))) {
      throw new ConvexError({ message: "Not authorized", code: "FORBIDDEN" });
    }
    const existing = await ctx.db.get(args.id);
    if (!existing) throw new ConvexError({ message: "Incident not found", code: "NOT_FOUND" });
    if (!canAccessIncident(user, existing)) {
      throw new ConvexError({ message: "Not authorized for this location", code: "FORBIDDEN" });
    }
    const { id, ...fields } = args;
    if (existing.signedOffAt) {
      throw new ConvexError({ message: "This investigation is signed off. Reopen it to make changes.", code: "CONFLICT" });
    }
    requireAbuseReport(fields);
    const locationId = await resolveLocationId(ctx, user, fields);
    const now = new Date().toISOString();
    // Keep notification timestamps consistent with the checkboxes
    const notifyTimes = {
      familyNotifiedAt: fields.familyNotified ? existing.familyNotifiedAt ?? now : undefined,
      familyNotifiedNote: fields.familyNotified ? existing.familyNotifiedNote : undefined,
      physicianNotifiedAt: fields.physicianNotified ? existing.physicianNotifiedAt ?? now : undefined,
      physicianNotifiedNote: fields.physicianNotified ? existing.physicianNotifiedNote : undefined,
    };
    await ctx.db.patch(id, { ...fields, ...notifyTimes, locationId, updatedBy: user._id });
    const diff = diffFields(existing, fields);
    if (diff) {
      await logAction(ctx, {
        action: "incident.update", resourceType: "incident", resourceId: id, resourceLabel: existing.residentName ?? "Facility",
        description: `Edited incident from ${existing.incidentDate}: ${Object.keys(diff.after).join(", ")}`,
        before: diff.before, after: diff.after, leadId: existing.leadId,
      });
    }
    const reportChanged = fields.incidentType === "abuse_neglect" &&
      (existing.apsReportNumber !== fields.apsReportNumber || existing.apsReportedAt !== fields.apsReportedAt || existing.lawEnforcementReportNumber !== fields.lawEnforcementReportNumber);
    if (reportChanged) await logAbuseReport(ctx, id, fields);
    // Flag once; un-ticking later never deletes the change-log entry
    if (fields.significantChange && !existing.significantChangeId) await flagFromIncident(ctx, user, id, fields);
  },
});

export const updateStatus = mutation({
  args: {
    id: v.id("incidents"),
    status: v.union(v.literal("open"), v.literal("under_review"), v.literal("closed")),
    followUpNotes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    if (!(await canAccessIncidents(ctx, user))) {
      throw new ConvexError({ message: "Not authorized", code: "FORBIDDEN" });
    }
    const existing = await ctx.db.get(args.id);
    if (!existing) throw new ConvexError({ message: "Incident not found", code: "NOT_FOUND" });
    if (!canAccessIncident(user, existing)) {
      throw new ConvexError({ message: "Not authorized for this location", code: "FORBIDDEN" });
    }
    const patch: Record<string, unknown> = {
      status: args.status,
      updatedBy: user._id,
    };
    if (args.status === "closed") patch.resolvedAt = new Date().toISOString();
    if (args.followUpNotes !== undefined) patch.followUpNotes = args.followUpNotes;
    await ctx.db.patch(args.id, patch);
    if (existing.status !== args.status) {
      await logAction(ctx, {
        action: "incident.status_change", resourceType: "incident", resourceId: args.id, resourceLabel: existing.residentName ?? "Facility",
        description: `Moved incident from ${existing.incidentDate} to ${args.status.replace("_", " ")}`,
        before: { status: existing.status }, after: { status: args.status, followUpNotes: args.followUpNotes ?? null },
        leadId: existing.leadId,
      });
    }
  },
});

export const remove = mutation({
  args: { id: v.id("incidents") },
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx);
    if (user.role !== "admin" && user.role !== "corporate") {
      throw new ConvexError({ message: "Not authorized", code: "FORBIDDEN" });
    }
    const existing = await ctx.db.get(args.id);
    if (!existing) throw new ConvexError({ message: "Incident not found", code: "NOT_FOUND" });
    if (!canAccessIncident(user, existing)) {
      throw new ConvexError({ message: "Not authorized for this location", code: "FORBIDDEN" });
    }
    const actions = await ctx.db
      .query("incidentActions")
      .withIndex("by_incident", (q) => q.eq("incidentId", args.id))
      .take(100);
    for (const a of actions) await ctx.db.delete(a._id);
    await ctx.db.delete(args.id);
    await logAction(ctx, {
      action: "incident.delete", resourceType: "incident", resourceId: args.id, resourceLabel: existing.residentName ?? "Facility",
      description: `Deleted ${existing.severity} ${existing.incidentType.replace("_", " ")} incident from ${existing.incidentDate}`,
      before: { incidentType: existing.incidentType, severity: existing.severity, status: existing.status, description: existing.description },
      leadId: existing.leadId,
    });
  },
});
