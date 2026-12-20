import { opsQuery as query, opsMutation as mutation } from "./residentServer";
import { v, ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, isCorporate, canAccessLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { isFeatureOn, requireFeature } from "./featureGuard.ts";
import { suggestCharge } from "./chargeSuggestions.ts";
import { communityDay, rideItemName } from "./chargeLogic.ts";
import { isOutsideVisit } from "./outsideVisitLogic.ts";

export const purposeValidator = v.union(
  v.literal("medical"),
  v.literal("outing"),
  v.literal("errand"),
  v.literal("other"),
);

// Drivers move a ride forward through these steps from their run sheet
const NEXT_STATUS: Partial<Record<Doc<"rides">["status"], Doc<"rides">["status"]>> = {
  scheduled: "en_route",
  en_route: "arrived",
  arrived: "returned",
};

// A day's worth of rides is small, but keep a hard cap so the run sheet stays cheap
const MAX_RIDES_PER_RANGE = 200;
// Default lead time for rides requested from an appointment
const PICKUP_LEAD_MINUTES = 30;

async function requireStaff(ctx: QueryCtx | MutationCtx): Promise<Doc<"users">> {
  const user = await getCurrentUser(ctx);
  if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  // Family members sign in too, but have no staff role
  if (!user.role) throw new ConvexError({ message: "Staff access only", code: "FORBIDDEN" });
  return user;
}

async function getResident(ctx: QueryCtx | MutationCtx, user: Doc<"users">, leadId: Id<"leads">) {
  const lead = await ctx.db.get(leadId);
  if (!lead) throw new ConvexError({ message: "Resident not found", code: "NOT_FOUND" });
  if (!canAccessLocation(user, lead.locationId)) {
    throw new ConvexError({ message: "This resident is at another community", code: "FORBIDDEN" });
  }
  return lead;
}

async function getRide(ctx: MutationCtx, user: Doc<"users">, id: Id<"rides">) {
  const ride = await ctx.db.get(id);
  if (!ride) throw new ConvexError({ message: "Ride not found", code: "NOT_FOUND" });
  if (!canAccessLocation(user, ride.locationId)) {
    throw new ConvexError({ message: "This ride is at another community", code: "FORBIDDEN" });
  }
  return ride;
}

function validateTimes(pickupTime: string, returnTime?: string) {
  if (Number.isNaN(Date.parse(pickupTime))) {
    throw new ConvexError({ message: "Pickup time is invalid", code: "BAD_REQUEST" });
  }
  if (returnTime && returnTime <= pickupTime) {
    throw new ConvexError({ message: "Return time must be after pickup", code: "BAD_REQUEST" });
  }
}

export type RideRow = Doc<"rides"> & { driverName: string | null };

/** Rides with a pickup in [start, end), scoped to the caller's community. */
export const listRange = query({
  args: { start: v.string(), end: v.string() },
  handler: async (ctx, args): Promise<RideRow[]> => {
    const user = await getCurrentUser(ctx);
    if (!user || !user.role) return [];

    let rides: Doc<"rides">[];
    if (isCorporate(user)) {
      rides = await ctx.db
        .query("rides")
        .withIndex("by_pickup", (q) => q.gte("pickupTime", args.start).lt("pickupTime", args.end))
        .take(MAX_RIDES_PER_RANGE);
    } else if (user.locationId) {
      const locationId = user.locationId;
      rides = await ctx.db
        .query("rides")
        .withIndex("by_location_and_pickup", (q) =>
          q.eq("locationId", locationId).gte("pickupTime", args.start).lt("pickupTime", args.end),
        )
        .take(MAX_RIDES_PER_RANGE);
    } else {
      rides = [];
    }

    // Drop rides from communities with transportation turned off (checked once per community)
    const enabled = new Map<string, boolean>();
    for (const r of rides) {
      if (r.locationId && !enabled.has(r.locationId)) enabled.set(r.locationId, await isFeatureOn(ctx, r.locationId, "transportation"));
    }
    if (!rides.every((r) => !r.locationId || enabled.get(r.locationId))) {
      rides = rides.filter((r) => !r.locationId || enabled.get(r.locationId));
    }

    // Look up each driver once rather than per ride
    const driverIds = [...new Set(rides.flatMap((r) => (r.driverId ? [r.driverId] : [])))];
    const drivers = await Promise.all(driverIds.map((id) => ctx.db.get(id)));
    const names = new Map(drivers.flatMap((d) => (d ? [[d._id, d.name ?? d.email ?? "Driver"] as const] : [])));
    return rides.map((r) => ({ ...r, driverName: r.driverId ? (names.get(r.driverId) ?? null) : null }));
  },
});

/** Drivers available to assign, scoped to the caller's community. */
export const listDrivers = query({
  args: {},
  handler: async (ctx): Promise<{ _id: Id<"users">; name: string }[]> => {
    const user = await getCurrentUser(ctx);
    if (!user || !user.role) return [];
    // Corporate spans all communities, so only a single-community user can be checked here
    if (!isCorporate(user) && !(await isFeatureOn(ctx, user.locationId, "transportation"))) return [];
    const staff = isCorporate(user)
      ? await ctx.db.query("users").collect()
      : user.locationId
        ? await ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", user.locationId)).collect()
        : [];
    return staff
      .filter((d) => d.role === "driver" && d.isActive !== false)
      .map((d) => ({ _id: d._id, name: d.name ?? d.email ?? "Driver" }));
  },
});

/** The ride linked to an appointment, if one was requested. */
export const forAppointment = query({
  args: { appointmentId: v.id("appointments") },
  handler: async (ctx, args): Promise<Doc<"rides"> | null> => {
    const user = await getCurrentUser(ctx);
    if (!user || !user.role) return null;
    const ride = await ctx.db
      .query("rides")
      .withIndex("by_appointment", (q) => q.eq("appointmentId", args.appointmentId))
      .filter((q) => q.neq(q.field("status"), "cancelled"))
      .first();
    if (!ride || !canAccessLocation(user, ride.locationId)) return null;
    if (!(await isFeatureOn(ctx, ride.locationId, "transportation"))) return null;
    return ride;
  },
});

export const create = mutation({
  args: {
    leadId: v.id("leads"),
    pickupTime: v.string(),
    returnTime: v.optional(v.string()),
    destination: v.string(),
    destinationAddress: v.optional(v.string()),
    purpose: purposeValidator,
    escortNeeded: v.boolean(),
    wheelchairVan: v.boolean(),
    notes: v.optional(v.string()),
    driverId: v.optional(v.id("users")),
  },
  handler: async (ctx, args): Promise<Id<"rides">> => {
    const user = await requireStaff(ctx);
    const lead = await getResident(ctx, user, args.leadId);
    await requireFeature(ctx, lead.locationId, "transportation");
    const destination = args.destination.trim();
    if (!destination) throw new ConvexError({ message: "Destination is required", code: "BAD_REQUEST" });
    validateTimes(args.pickupTime, args.returnTime);

    const id = await ctx.db.insert("rides", {
      ...args,
      destination,
      locationId: lead.locationId,
      residentName: `${lead.firstName} ${lead.lastName}`.trim(),
      status: "scheduled",
      createdBy: user._id,
    });
    await logAction(ctx, {
      action: "ride.create",
      resourceType: "ride",
      resourceId: id,
      resourceLabel: destination,
      description: `Booked a ride to ${destination} for ${lead.firstName} ${lead.lastName}`,
      leadId: lead._id,
    });
    return id;
  },
});

export const update = mutation({
  args: {
    id: v.id("rides"),
    pickupTime: v.optional(v.string()),
    returnTime: v.optional(v.string()),
    destination: v.optional(v.string()),
    destinationAddress: v.optional(v.string()),
    purpose: v.optional(purposeValidator),
    escortNeeded: v.optional(v.boolean()),
    wheelchairVan: v.optional(v.boolean()),
    notes: v.optional(v.string()),
    driverId: v.optional(v.union(v.id("users"), v.null())),
  },
  handler: async (ctx, args): Promise<null> => {
    const user = await requireStaff(ctx);
    const { id, driverId, ...fields } = args;
    const ride = await getRide(ctx, user, id);
    await requireFeature(ctx, ride.locationId, "transportation");
    validateTimes(fields.pickupTime ?? ride.pickupTime, fields.returnTime ?? ride.returnTime);
    if (fields.destination !== undefined && !fields.destination.trim()) {
      throw new ConvexError({ message: "Destination is required", code: "BAD_REQUEST" });
    }
    // null clears the driver; undefined leaves it unchanged
    await ctx.db.patch(id, {
      ...fields,
      ...(driverId !== undefined ? { driverId: driverId ?? undefined } : {}),
    });
    return null;
  },
});

/** Driver run-sheet step: check out, arrived, returned. */
export const advanceStatus = mutation({
  args: { id: v.id("rides") },
  handler: async (ctx, args): Promise<Doc<"rides">["status"]> => {
    const user = await requireStaff(ctx);
    const ride = await getRide(ctx, user, args.id);
    await requireFeature(ctx, ride.locationId, "transportation");
    const next = NEXT_STATUS[ride.status];
    if (!next) throw new ConvexError({ message: "This ride is already finished", code: "BAD_REQUEST" });

    const now = new Date().toISOString();
    const stamp =
      next === "en_route" ? { checkedOutAt: now } : next === "arrived" ? { arrivedAt: now } : { returnedAt: now };
    // Whoever checks the ride out becomes its driver if none was assigned
    const driver = next === "en_route" && !ride.driverId ? { driverId: user._id } : {};
    await ctx.db.patch(ride._id, { status: next, ...stamp, ...driver });
    await logAction(ctx, {
      action: `ride.${next}`,
      resourceType: "ride",
      resourceId: ride._id,
      resourceLabel: ride.destination,
      description: `${ride.residentName}: ride marked ${next.replace("_", " ")}`,
      before: { status: ride.status },
      after: { status: next },
      leadId: ride.leadId,
    });
    if (next === "returned") {
      await suggestCharge(ctx, user, {
        leadId: ride.leadId, source: "ride", sourceId: ride._id, itemName: rideItemName(ride.purpose),
        fallbackCategory: "transportation", quantity: 1, serviceDate: communityDay(ride.pickupTime),
        detail: `Ride to ${ride.destination}`,
      });
    }
    return next;
  },
});

export const cancel = mutation({
  args: { id: v.id("rides") },
  handler: async (ctx, args): Promise<null> => {
    const user = await requireStaff(ctx);
    const ride = await getRide(ctx, user, args.id);
    await requireFeature(ctx, ride.locationId, "transportation");
    if (ride.status === "returned") {
      throw new ConvexError({ message: "A completed ride can't be cancelled", code: "BAD_REQUEST" });
    }
    await ctx.db.patch(ride._id, { status: "cancelled" });
    await logAction(ctx, {
      action: "ride.cancel",
      resourceType: "ride",
      resourceId: ride._id,
      resourceLabel: ride.destination,
      description: `Cancelled ${ride.residentName}'s ride to ${ride.destination}`,
      leadId: ride.leadId,
    });
    return null;
  },
});

/** One click from an appointment: pickup 30 min before, return at the appointment end. */
export const requestFromAppointment = mutation({
  args: { appointmentId: v.id("appointments") },
  handler: async (ctx, args): Promise<Id<"rides">> => {
    const user = await requireStaff(ctx);
    const appt = await ctx.db.get(args.appointmentId);
    if (!appt) throw new ConvexError({ message: "Appointment not found", code: "NOT_FOUND" });
    if (!appt.leadId) {
      throw new ConvexError({ message: "Link this appointment to a resident first", code: "BAD_REQUEST" });
    }
    const lead = await getResident(ctx, user, appt.leadId);
    await requireFeature(ctx, lead.locationId, "transportation");

    const existing = await ctx.db
      .query("rides")
      .withIndex("by_appointment", (q) => q.eq("appointmentId", appt._id))
      .filter((q) => q.neq(q.field("status"), "cancelled"))
      .first();
    if (existing) throw new ConvexError({ message: "A ride is already booked for this appointment", code: "CONFLICT" });

    const pickupTime = new Date(Date.parse(appt.startTime) - PICKUP_LEAD_MINUTES * 60_000).toISOString();
    const destination = appt.location?.trim() || appt.title;
    const id = await ctx.db.insert("rides", {
      leadId: lead._id,
      locationId: lead.locationId,
      residentName: `${lead.firstName} ${lead.lastName}`.trim(),
      pickupTime,
      returnTime: appt.endTime > appt.startTime ? appt.endTime : undefined,
      destination,
      purpose: appt.type === "other" || isOutsideVisit(appt.type) ? "medical" : "other",
      escortNeeded: false,
      wheelchairVan: false,
      notes: `For appointment: ${appt.title}`,
      appointmentId: appt._id,
      status: "scheduled",
      createdBy: user._id,
    });
    await logAction(ctx, {
      action: "ride.create",
      resourceType: "ride",
      resourceId: id,
      resourceLabel: destination,
      description: `Requested a ride for appointment "${appt.title}"`,
      leadId: lead._id,
    });
    return id;
  },
});
