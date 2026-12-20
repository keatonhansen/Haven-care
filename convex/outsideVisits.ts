import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, getCurrentUser, resolveLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { isFeatureOn, requireFeature } from "./featureGuard.ts";
import { fail, isDay } from "./maintenanceAccess.ts";
import {
  LIMITS, OUTSIDE_VISIT_LABELS, defaultTitle, isOutsideVisit, outsideVisitTypeValidator,
  shiftIso, validateVisitTimes, visitOutcomeValidator,
} from "./outsideVisitLogic.ts";

const MAX_RANGE = 400;
const MAX_RESIDENT_VISITS = 50;
const MAX_RESIDENTS = 500;
const PICKUP_LEAD_MINUTES = 30;
const DAY_MS = 86_400_000;
const MAX_RANGE_DAYS = 45;

const residentName = (l: Doc<"leads">) => `${l.firstName} ${l.lastName}`.trim();
const staffName = (u: Doc<"users">) => u.name ?? u.email ?? "Staff";
const clean = (s: string | undefined, max: number) => s?.trim().slice(0, max) || undefined;

async function requireStaff(ctx: QueryCtx | MutationCtx): Promise<Doc<"users">> {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Please sign in");
  if (!user.role) return fail("FORBIDDEN", "Staff access only");
  return user;
}

async function residentFor(ctx: MutationCtx, user: Doc<"users">, leadId: Id<"leads">) {
  const lead = await ctx.db.get("leads", leadId);
  if (!lead) return fail("NOT_FOUND", "Resident not found");
  if (!lead.locationId || !canAccessLocation(user, lead.locationId)) return fail("FORBIDDEN", "This resident is at another community");
  return lead;
}

async function visitFor(ctx: MutationCtx, user: Doc<"users">, id: Id<"appointments">) {
  const appt = await ctx.db.get("appointments", id);
  if (!appt || !isOutsideVisit(appt.type) || !appt.leadId) return fail("NOT_FOUND", "Appointment not found");
  const lead = await residentFor(ctx, user, appt.leadId);
  return { appt, lead };
}

/** The live (not cancelled) ride booked for a visit, if any. */
async function activeRide(ctx: QueryCtx | MutationCtx, appointmentId: Id<"appointments">) {
  const rides = await ctx.db.query("rides").withIndex("by_appointment", (q) => q.eq("appointmentId", appointmentId)).take(10);
  return rides.find((r) => r.status !== "cancelled") ?? null;
}

type RideInfo = { id: Id<"rides">; status: Doc<"rides">["status"]; pickupTime: string } | null;
const rideInfo = (r: Doc<"rides"> | null): RideInfo => (r ? { id: r._id, status: r.status, pickupTime: r.pickupTime } : null);

function visitRow(a: Doc<"appointments">, ride: Doc<"rides"> | null, name: string | null, unit: string | null) {
  return {
    _id: a._id, leadId: a.leadId ?? null, residentName: name, unitNumber: unit, title: a.title, type: a.type,
    startTime: a.startTime, endTime: a.endTime, status: a.status, location: a.location ?? null,
    providerName: a.providerName ?? null, providerPhone: a.providerPhone ?? null, reason: a.reason ?? null,
    notes: a.notes ?? null, visitSummary: a.visitSummary ?? null, followUpOn: a.followUpOn ?? null,
    outcomeByName: a.outcomeByName ?? null, ride: rideInfo(ride),
  };
}
export type VisitRow = ReturnType<typeof visitRow>;

// ─── Queries ─────────────────────────────────────────────────────────────────

/** Outside visits starting in [start, end) at one community, with each visit's ride. */
export const range = query({
  args: { locationId: v.optional(v.id("locations")), start: v.string(), end: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user?.role) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return null;
    if (!(await isFeatureOn(ctx, locationId, "outside_appointments"))) return null;
    if (Date.parse(args.end) - Date.parse(args.start) > MAX_RANGE_DAYS * DAY_MS) return fail("BAD_REQUEST", "Range is too long");

    const appts = await ctx.db
      .query("appointments")
      .withIndex("by_location_and_start", (q) => q.eq("locationId", locationId).gte("startTime", args.start).lt("startTime", args.end))
      .take(MAX_RANGE);
    const visits = appts.filter((a) => isOutsideVisit(a.type));

    const leadIds = [...new Set(visits.flatMap((a) => (a.leadId ? [a.leadId] : [])))];
    const [leads, rides] = await Promise.all([
      Promise.all(leadIds.map((id) => ctx.db.get("leads", id))),
      Promise.all(visits.map((a) => activeRide(ctx, a._id))),
    ]);
    const byId = new Map(leads.flatMap((l) => (l ? [[l._id, l] as const] : [])));
    return {
      locationId,
      visits: visits.map((a, i) => {
        const lead = a.leadId ? byId.get(a.leadId) : undefined;
        return visitRow(a, rides[i], lead ? residentName(lead) : null, lead?.unitNumber ?? null);
      }),
    };
  },
});

/** One resident's outside visits, newest first. */
export const forResident = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, { leadId }) => {
    const user = await getCurrentUser(ctx);
    if (!user?.role) return null;
    const lead = await ctx.db.get("leads", leadId);
    if (!lead || !canAccessLocation(user, lead.locationId)) return null;
    if (!(await isFeatureOn(ctx, lead.locationId, "outside_appointments"))) return null;
    const appts = await ctx.db.query("appointments").withIndex("by_lead", (q) => q.eq("leadId", leadId)).order("desc").take(MAX_RESIDENT_VISITS * 2);
    const visits = appts.filter((a) => isOutsideVisit(a.type)).slice(0, MAX_RESIDENT_VISITS);
    const rides = await Promise.all(visits.map((a) => activeRide(ctx, a._id)));
    return visits
      .map((a, i) => visitRow(a, rides[i], residentName(lead), lead.unitNumber ?? null))
      .sort((a, b) => b.startTime.localeCompare(a.startTime));
  },
});

/** Current residents to pick from, with mobility aids so the ride can default to the wheelchair van. */
export const residents = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user?.role) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return null;
    if (!(await isFeatureOn(ctx, locationId, "outside_appointments"))) return null;
    const rows = await ctx.db
      .query("leads")
      .withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "moved_in"))
      .take(MAX_RESIDENTS);
    return rows
      .map((l) => ({ _id: l._id, name: residentName(l), unitNumber: l.unitNumber ?? null, mobilityAids: l.mobilityAids ?? null, primaryPhysician: l.primaryPhysician ?? null }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

// ─── Mutations ───────────────────────────────────────────────────────────────

const visitFields = {
  type: outsideVisitTypeValidator,
  providerName: v.optional(v.string()),
  providerPhone: v.optional(v.string()),
  location: v.optional(v.string()),
  reason: v.optional(v.string()),
  notes: v.optional(v.string()),
  startTime: v.string(),
  endTime: v.string(),
};

function cleanFields(args: { providerName?: string; providerPhone?: string; location?: string; reason?: string; notes?: string }) {
  return {
    providerName: clean(args.providerName, LIMITS.text),
    providerPhone: clean(args.providerPhone, LIMITS.phone),
    location: clean(args.location, LIMITS.text * 2),
    reason: clean(args.reason, LIMITS.text * 2),
    notes: clean(args.notes, LIMITS.notes),
  };
}

/** Books an outside visit and, if asked, the ride there (pickup 30 minutes before). */
export const schedule = mutation({
  args: {
    leadId: v.id("leads"),
    ...visitFields,
    ride: v.optional(v.object({ escortNeeded: v.boolean(), wheelchairVan: v.boolean() })),
  },
  handler: async (ctx, args): Promise<Id<"appointments">> => {
    const user = await requireStaff(ctx);
    const lead = await residentFor(ctx, user, args.leadId);
    await requireFeature(ctx, lead.locationId, "outside_appointments");
    const problem = validateVisitTimes(args.startTime, args.endTime);
    if (problem) return fail("BAD_REQUEST", problem);
    const fields = cleanFields(args);
    const title = defaultTitle(args.type, fields.providerName);

    const id = await ctx.db.insert("appointments", {
      leadId: lead._id, locationId: lead.locationId, title, type: args.type, ...fields,
      startTime: args.startTime, endTime: args.endTime, status: "scheduled", createdBy: user._id,
    });
    if (args.ride) {
      const destination = fields.location ?? fields.providerName ?? title;
      await ctx.db.insert("rides", {
        leadId: lead._id, locationId: lead.locationId, residentName: residentName(lead),
        pickupTime: new Date(Date.parse(args.startTime) - PICKUP_LEAD_MINUTES * 60_000).toISOString(),
        returnTime: args.endTime, destination, purpose: "medical",
        escortNeeded: args.ride.escortNeeded, wheelchairVan: args.ride.wheelchairVan,
        notes: `For appointment: ${title}`, appointmentId: id, status: "scheduled", createdBy: user._id,
      });
    }
    await logAction(ctx, {
      action: "appointment.create", resourceType: "appointment", resourceId: id, resourceLabel: title,
      description: `Scheduled ${OUTSIDE_VISIT_LABELS[args.type].toLowerCase()} visit for ${residentName(lead)}${args.ride ? " with a ride" : ""}`,
      leadId: lead._id,
    });
    return id;
  },
});

/** Edits a visit. If the time moves, a ride that hasn't left yet moves with it. */
export const update = mutation({
  args: { id: v.id("appointments"), ...visitFields },
  handler: async (ctx, args): Promise<{ rideMoved: boolean }> => {
    const user = await requireStaff(ctx);
    const { appt, lead } = await visitFor(ctx, user, args.id);
    await requireFeature(ctx, lead.locationId, "outside_appointments");
    if (appt.status !== "scheduled") return fail("BAD_REQUEST", "Only upcoming visits can be edited");
    const problem = validateVisitTimes(args.startTime, args.endTime);
    if (problem) return fail("BAD_REQUEST", problem);
    const fields = cleanFields(args);
    await ctx.db.patch("appointments", appt._id, {
      ...fields, type: args.type, title: defaultTitle(args.type, fields.providerName), startTime: args.startTime, endTime: args.endTime,
    });

    let rideMoved = false;
    const ride = await activeRide(ctx, appt._id);
    if (ride?.status === "scheduled" && (args.startTime !== appt.startTime || args.endTime !== appt.endTime)) {
      await ctx.db.patch("rides", ride._id, {
        pickupTime: shiftIso(ride.pickupTime, appt.startTime, args.startTime),
        returnTime: args.endTime,
      });
      rideMoved = true;
    }
    await logAction(ctx, {
      action: "appointment.update", resourceType: "appointment", resourceId: appt._id, resourceLabel: appt.title,
      before: { startTime: appt.startTime }, after: { startTime: args.startTime },
      description: `Updated ${residentName(lead)}'s ${OUTSIDE_VISIT_LABELS[args.type].toLowerCase()} visit${rideMoved ? " and moved the ride" : ""}`,
      leadId: lead._id,
    });
    return { rideMoved };
  },
});

/** Records how a visit went. Cancelling or a no-show also cancels a ride that hasn't left. */
export const recordOutcome = mutation({
  args: {
    id: v.id("appointments"),
    outcome: visitOutcomeValidator,
    visitSummary: v.optional(v.string()),
    followUpOn: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ rideCancelled: boolean }> => {
    const user = await requireStaff(ctx);
    const { appt, lead } = await visitFor(ctx, user, args.id);
    await requireFeature(ctx, lead.locationId, "outside_appointments");
    if (args.followUpOn !== undefined && !isDay(args.followUpOn)) return fail("BAD_REQUEST", "Follow-up date is invalid");
    if (args.followUpOn && args.outcome !== "completed") return fail("BAD_REQUEST", "Only completed visits can have a follow-up");
    if (args.followUpOn && args.followUpOn <= appt.startTime.slice(0, 10)) return fail("BAD_REQUEST", "Follow-up must be after the visit");

    await ctx.db.patch("appointments", appt._id, {
      status: args.outcome,
      visitSummary: clean(args.visitSummary, LIMITS.summary),
      followUpOn: args.outcome === "completed" ? args.followUpOn : undefined,
      outcomeByName: staffName(user),
    });

    let rideCancelled = false;
    if (args.outcome !== "completed") {
      const ride = await activeRide(ctx, appt._id);
      if (ride?.status === "scheduled") {
        await ctx.db.patch("rides", ride._id, { status: "cancelled" });
        rideCancelled = true;
      }
    }
    await logAction(ctx, {
      action: `appointment.${args.outcome}`, resourceType: "appointment", resourceId: appt._id, resourceLabel: appt.title,
      before: { status: appt.status }, after: { status: args.outcome },
      description: `${residentName(lead)}'s ${appt.title} marked ${args.outcome.replace("_", "-")}${rideCancelled ? "; ride cancelled" : ""}`,
      leadId: lead._id,
    });
    return { rideCancelled };
  },
});
