import { ConvexError, v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { opsMutation as mutation, opsQuery as query } from "./residentServer";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, getCurrentUser, resolveLocation } from "./locationScope";
import { logAction } from "./auditLog";
import { ROOM_STATUS_LABELS, daysBetween, holdExpired, matchingEntries, noticeDaysLeft, noticeError } from "./availabilityLogic";
import { can } from "./permissionGuard";
import { longDate as dateLabel } from "./waitlistEmailLogic";
import { currentlyOut, toAway } from "./residentLeaves";
import { progressByRoom } from "./turnover";

const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};
export const canEditBoard = (ctx: QueryCtx | MutationCtx, u: Doc<"users">) => can(ctx, u, "apartments", "edit");
const todayUtc = () => new Date().toISOString().slice(0, 10);
const roomTypeV = v.union(v.literal("private"), v.literal("semi_private"), v.literal("studio"), v.literal("one_bedroom"));
const statusV = v.union(v.literal("available"), v.literal("occupied"), v.literal("reserved"), v.literal("maintenance"));
const NOTIFY_ROLES = new Set(["admin", "sales", "marketing", "front_desk"]);

export async function requireEditor(ctx: QueryCtx | MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Sign in first");
  if (!(await canEditBoard(ctx, user))) fail("FORBIDDEN", "Only administrators, sales and front desk can change apartments");
  return user;
}

export async function accessibleRoom(ctx: QueryCtx | MutationCtx, user: Doc<"users">, roomId: Id<"rooms">) {
  const room = await ctx.db.get(roomId);
  if (!room) return fail("NOT_FOUND", "Apartment not found");
  if (!room.locationId || !canAccessLocation(user, room.locationId)) fail("FORBIDDEN", "You don't have access to this community");
  return room as Doc<"rooms"> & { locationId: Id<"locations"> };
}

const roomLabel = (r: Doc<"rooms">) => `Apt ${r.roomNumber}`;

/** Tell leasing staff when a vacancy matches people on the waitlist. */
export async function notifyMatches(ctx: MutationCtx, room: Doc<"rooms">, locationId: Id<"locations">, opensOn?: string) {
  const entries = await ctx.db.query("waitlist_entries").withIndex("by_location_and_status", (q) => q.eq("locationId", locationId).eq("status", "active")).collect();
  const hits = matchingEntries(room, entries);
  if (hits.length === 0) return 0;
  const first = await ctx.db.get(hits[0].leadId);
  const staff = await ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(200);
  for (const u of staff) {
    if (!u.role || !NOTIFY_ROLES.has(u.role) || u.isActive === false) continue;
    await ctx.db.insert("notifications", {
      userId: u._id,
      type: "waitlist_match",
      title: opensOn
        ? `${roomLabel(room)} opens ${dateLabel(opensOn)}: ${hits.length} on the waitlist match`
        : `${roomLabel(room)} is open: ${hits.length} on the waitlist match`,
      body: first ? `First in line: ${first.firstName} ${first.lastName}. Open the waitlist to make an offer.` : "Open the waitlist to make an offer.",
      leadId: hits[0].leadId,
    });
  }
  return hits.length;
}

/** Waitlist entry that holds this apartment goes back in line, or is placed. */
async function settleOffer(ctx: MutationCtx, room: Doc<"rooms">, outcome: "active" | "placed") {
  if (!room.holdLeadId) return;
  const entries = await ctx.db.query("waitlist_entries").withIndex("by_lead", (q) => q.eq("leadId", room.holdLeadId!)).collect();
  for (const e of entries) {
    if (e.status === "offered" && e.offeredRoomId === room._id) {
      await ctx.db.patch(e._id, { status: outcome, ...(outcome === "active" ? { offeredRoomId: undefined, offeredAt: undefined } : { closedOn: todayUtc() }) });
    }
  }
}

/** When an apartment leaves turnover, keep how long it took for the trends charts. */
export async function logTurnoverEnd(ctx: MutationCtx, room: Doc<"rooms">, nextStatus: Doc<"rooms">["status"], today: string) {
  if (room.status !== "maintenance" || nextStatus === "maintenance" || !room.turnoverSince || !room.locationId) return;
  await ctx.db.insert("turnover_log", { roomId: room._id, locationId: room.locationId, startedOn: room.turnoverSince, endedOn: today });
}

const CLEAR = {
  currentLeadId: undefined, holdLeadId: undefined, holdUntil: undefined, turnoverSince: undefined, readyOn: undefined,
  noticeGivenOn: undefined, plannedMoveOut: undefined,
};

/** On move-in: mark the lead's apartment occupied (the one held for them, or by unit number) and close their waitlist entry. */
export async function placeInRoom(ctx: MutationCtx, leadId: Id<"leads">, unitNumber: string | undefined) {
  const lead = await ctx.db.get(leadId);
  if (!lead?.locationId) return;
  const locationId = lead.locationId;
  const rooms = await ctx.db.query("rooms").withIndex("by_location", (q) => q.eq("locationId", locationId)).collect();
  const room = rooms.find((r) => r.status === "reserved" && r.holdLeadId === leadId) ?? (unitNumber ? rooms.find((r) => r.roomNumber === unitNumber && r.status !== "occupied") : undefined);
  const today = todayUtc();
  if (room) {
    await logTurnoverEnd(ctx, room, "occupied", today);
    await ctx.db.patch(room._id, { ...CLEAR, status: "occupied", currentLeadId: leadId, statusChangedOn: today });
  }
  const entries = await ctx.db.query("waitlist_entries").withIndex("by_lead", (q) => q.eq("leadId", leadId)).collect();
  for (const e of entries) if (e.status === "active" || e.status === "offered") await ctx.db.patch(e._id, { status: "placed", closedOn: today });
}

/** Starts the turnover clock when a resident moves out. Called from the pipeline. */
export async function startTurnover(ctx: MutationCtx, leadId: Id<"leads">) {
  const room = await ctx.db.query("rooms").withIndex("by_current_lead", (q) => q.eq("currentLeadId", leadId)).first();
  if (!room) return;
  const today = todayUtc();
  await ctx.db.patch(room._id, { ...CLEAR, status: "maintenance", turnoverSince: today, statusChangedOn: today });
}

export const board = query({
  args: { locationId: v.optional(v.id("locations")), today: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    let locationId = await resolveLocation(ctx, user, args.locationId);
    // Corporate users default to the first community; land on one that actually has apartments
    if (!args.locationId && locationId) {
      const start = locationId;
      const here = await ctx.db.query("rooms").withIndex("by_location", (q) => q.eq("locationId", start)).first();
      const any = here ? null : await ctx.db.query("rooms").first();
      if (any?.locationId && canAccessLocation(user, any.locationId)) locationId = any.locationId;
    }
    if (!locationId) return null;
    const loc = locationId;
    const [rooms, entries, awayNow] = await Promise.all([
      ctx.db.query("rooms").withIndex("by_location", (q) => q.eq("locationId", loc)).collect(),
      ctx.db.query("waitlist_entries").withIndex("by_location_and_status", (q) => q.eq("locationId", loc).eq("status", "active")).collect(),
      currentlyOut(ctx, loc),
    ]);
    const makeReady = await progressByRoom(ctx, rooms);
    const names = new Map<Id<"leads">, string>();
    // First in line for each apartment whose resident gave notice
    const nextFor = new Map(rooms.filter((r) => r.status === "occupied" && r.plannedMoveOut).map((r) => [r._id, matchingEntries(r, entries)[0]?.leadId]));
    for (const id of new Set([...rooms.flatMap((r) => [r.currentLeadId, r.holdLeadId]), ...nextFor.values()].filter((x): x is Id<"leads"> => !!x))) {
      const l = await ctx.db.get(id);
      if (l) names.set(id, `${l.firstName} ${l.lastName}`);
    }
    const counts = { occupied: 0, available: 0, reserved: 0, maintenance: 0 };
    let onNotice = 0;
    const out = rooms.map((r) => {
      counts[r.status]++;
      if (r.status === "occupied" && r.plannedMoveOut) onNotice++;
      return {
        ...r,
        // Older rooms kept the resident name in notes before residents were linked
        residentName: r.currentLeadId ? names.get(r.currentLeadId) ?? null : r.status === "occupied" ? r.notes ?? null : null,
        holdName: r.holdLeadId ? names.get(r.holdLeadId) ?? null : null,
        matchCount: r.status === "available" || (r.status === "occupied" && r.plannedMoveOut) ? matchingEntries(r, entries).length : 0,
        noticeDaysLeft: r.status === "occupied" ? noticeDaysLeft(r.plannedMoveOut, args.today) : null,
        nextInLine: nextFor.get(r._id) ? names.get(nextFor.get(r._id)!) ?? null : null,
        daysInStatus: r.statusChangedOn ? daysBetween(r.statusChangedOn, args.today) : null,
        holdExpired: r.status === "reserved" && holdExpired(r.holdUntil, args.today),
        away: r.status === "occupied" && r.currentLeadId && awayNow.get(r.currentLeadId) ? toAway(awayNow.get(r.currentLeadId)!) : null,
        makeReady: makeReady.get(r._id) ?? null,
      };
    });
    out.sort((a, b) => a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true }));
    return {
      locationId,
      canEdit: await canEditBoard(ctx, user),
      canDelete: user.role === "admin" || user.role === "corporate",
      rooms: out,
      wings: [...new Set(rooms.map((r) => r.wing).filter((w): w is string => !!w))].sort(),
      counts,
      onNotice,
      awayCount: awayNow.size,
      waitlistCount: entries.length,
    };
  },
});

/** Residents at the community who could be placed in an apartment. */
export const residentOptions = query({
  args: { locationId: v.id("locations") },
  handler: async (ctx, { locationId }) => {
    const user = await getCurrentUser(ctx);
    if (!user || !canAccessLocation(user, locationId)) return [];
    const leads = await ctx.db.query("leads").withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "moved_in")).collect();
    return leads.map((l) => ({ _id: l._id, name: `${l.firstName} ${l.lastName}` })).sort((a, b) => a.name.localeCompare(b.name));
  },
});

export const saveRoom = mutation({
  args: {
    id: v.optional(v.id("rooms")),
    locationId: v.optional(v.id("locations")),
    roomNumber: v.string(),
    wing: v.optional(v.string()),
    floor: v.optional(v.string()),
    roomType: roomTypeV,
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireEditor(ctx);
    const roomNumber = args.roomNumber.trim();
    if (!roomNumber) fail("BAD_REQUEST", "Enter an apartment number");
    const fields = { roomNumber, wing: args.wing?.trim() || undefined, floor: args.floor?.trim() || undefined, roomType: args.roomType, notes: args.notes?.trim() || undefined, updatedBy: user._id };
    const locationId = args.id ? (await accessibleRoom(ctx, user, args.id)).locationId : await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return fail("FORBIDDEN", "Pick a community you have access to");
    const dupes = await ctx.db.query("rooms").withIndex("by_location", (q) => q.eq("locationId", locationId)).collect();
    if (dupes.some((r) => r.roomNumber === roomNumber && r._id !== args.id)) fail("CONFLICT", `Apartment ${roomNumber} already exists`);
    if (args.id) {
      await ctx.db.patch(args.id, fields);
      return args.id;
    }
    return ctx.db.insert("rooms", { ...fields, locationId, status: "available", statusChangedOn: todayUtc() });
  },
});

export const removeRoom = mutation({
  args: { id: v.id("rooms") },
  handler: async (ctx, { id }) => {
    const user = await requireEditor(ctx);
    if (user.role !== "admin" && user.role !== "corporate") fail("FORBIDDEN", "Only an administrator can delete an apartment");
    const room = await accessibleRoom(ctx, user, id);
    if (room.status === "occupied" || room.status === "reserved") fail("BAD_REQUEST", "Move the resident out or release the hold first");
    await ctx.db.delete(id);
    await logAction(ctx, { action: "delete", resourceType: "room", resourceId: id, resourceLabel: roomLabel(room), description: `Deleted ${roomLabel(room)}` });
    return null;
  },
});

export const setStatus = mutation({
  args: {
    roomId: v.id("rooms"),
    status: statusV,
    residentLeadId: v.optional(v.id("leads")),
    holdLeadId: v.optional(v.id("leads")),
    holdUntil: v.optional(v.string()),
    readyOn: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireEditor(ctx);
    const room = await accessibleRoom(ctx, user, args.roomId);
    const today = todayUtc();
    for (const id of [args.residentLeadId, args.holdLeadId]) {
      if (!id) continue;
      const lead = await ctx.db.get(id);
      if (!lead || lead.locationId !== room.locationId) fail("BAD_REQUEST", "That person isn't at this community");
    }
    if (args.status === "reserved" && !args.holdUntil) fail("BAD_REQUEST", "Pick how long to hold the apartment");
    if (args.residentLeadId) {
      const other = await ctx.db.query("rooms").withIndex("by_current_lead", (q) => q.eq("currentLeadId", args.residentLeadId)).first();
      if (other && other._id !== room._id) fail("CONFLICT", `That resident is already in Apt ${other.roomNumber}`);
    }

    // A held apartment changing hands settles the waitlist offer tied to it
    if (room.status === "reserved" && room.holdLeadId) {
      const placed = args.status === "occupied" && args.residentLeadId === room.holdLeadId;
      const kept = args.status === "reserved" && args.holdLeadId === room.holdLeadId;
      if (!kept) await settleOffer(ctx, room, placed ? "placed" : "active");
    }

    const changed = args.status !== room.status;
    await logTurnoverEnd(ctx, room, args.status, today);
    await ctx.db.patch(room._id, {
      ...CLEAR,
      status: args.status,
      ...(args.status === "occupied" && { currentLeadId: args.residentLeadId }),
      // A notice belongs to the resident; keep it unless someone else is now in the apartment
      ...(args.status === "occupied" && room.status === "occupied" && args.residentLeadId === room.currentLeadId && { noticeGivenOn: room.noticeGivenOn, plannedMoveOut: room.plannedMoveOut }),
      ...(args.status === "reserved" && { holdLeadId: args.holdLeadId, holdUntil: args.holdUntil }),
      ...(args.status === "maintenance" && { turnoverSince: room.status === "maintenance" ? room.turnoverSince : today, readyOn: args.readyOn }),
      ...(changed && { statusChangedOn: today }),
      updatedBy: user._id,
    });
    await logAction(ctx, {
      action: "update", resourceType: "room", resourceId: room._id, resourceLabel: roomLabel(room),
      description: `${roomLabel(room)}: ${ROOM_STATUS_LABELS[room.status]} → ${ROOM_STATUS_LABELS[args.status]}`,
    });
    const matched = args.status === "available" && changed ? await notifyMatches(ctx, room, room.locationId) : 0;
    return { matched };
  },
});

/** Record (or change) the resident's move-out notice. Leasing staff hear about waitlist matches the first time. */
export const giveNotice = mutation({
  args: { roomId: v.id("rooms"), noticeGivenOn: v.string(), plannedMoveOut: v.string() },
  handler: async (ctx, args) => {
    const user = await requireEditor(ctx);
    const room = await accessibleRoom(ctx, user, args.roomId);
    if (room.status !== "occupied") fail("BAD_REQUEST", "Only an occupied apartment can have a move-out notice");
    const err = noticeError(args.noticeGivenOn, args.plannedMoveOut);
    if (err) fail("BAD_REQUEST", err);
    const isNew = !room.plannedMoveOut;
    await ctx.db.patch(room._id, { noticeGivenOn: args.noticeGivenOn, plannedMoveOut: args.plannedMoveOut, updatedBy: user._id });
    const text = `Move-out notice for ${roomLabel(room)}: given ${dateLabel(args.noticeGivenOn)}, moving out ${dateLabel(args.plannedMoveOut)}`;
    if (room.currentLeadId) await ctx.db.insert("activities", { leadId: room.currentLeadId, userId: user._id, type: "note", content: text });
    await logAction(ctx, { action: "update", resourceType: "room", resourceId: room._id, resourceLabel: roomLabel(room), description: isNew ? text : `Updated ${text.charAt(0).toLowerCase()}${text.slice(1)}`, leadId: room.currentLeadId });
    const matched = isNew ? await notifyMatches(ctx, room, room.locationId, args.plannedMoveOut) : 0;
    return { matched };
  },
});

/** The resident is staying after all. */
export const withdrawNotice = mutation({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, { roomId }) => {
    const user = await requireEditor(ctx);
    const room = await accessibleRoom(ctx, user, roomId);
    if (!room.plannedMoveOut) return null;
    await ctx.db.patch(room._id, { noticeGivenOn: undefined, plannedMoveOut: undefined, updatedBy: user._id });
    const text = `Move-out notice for ${roomLabel(room)} withdrawn`;
    if (room.currentLeadId) await ctx.db.insert("activities", { leadId: room.currentLeadId, userId: user._id, type: "note", content: text });
    await logAction(ctx, { action: "update", resourceType: "room", resourceId: room._id, resourceLabel: roomLabel(room), description: text, leadId: room.currentLeadId });
    return null;
  },
});

/** One-time: rooms created before communities were tracked belong to St. George. */
export const backfillLocation = internalMutation({
  args: { locationId: v.id("locations") },
  handler: async (ctx, { locationId }) => {
    const rooms = await ctx.db.query("rooms").take(1000);
    let n = 0;
    for (const r of rooms) {
      if (r.locationId) continue;
      await ctx.db.patch(r._id, { locationId, statusChangedOn: r.statusChangedOn ?? todayUtc() });
      n++;
    }
    return n;
  },
});
