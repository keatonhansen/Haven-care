import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, getCurrentUser, resolveLocation } from "./locationScope";
import { logAction } from "./auditLog";
import { byPriority, matches, swapTarget } from "./availabilityLogic";
import { accessibleRoom, canEditBoard, requireEditor } from "./rooms";

const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};
const todayUtc = () => new Date().toISOString().slice(0, 10);
const isDate = (d: string | undefined) => !d || /^\d{4}-\d{2}-\d{2}$/.test(d);
const OPEN = ["active", "offered"] as const;
const fullName = (l: Doc<"leads">) => `${l.firstName} ${l.lastName}`;

async function openEntries(ctx: Parameters<typeof getCurrentUser>[0], locationId: Id<"locations">) {
  const [a, o] = await Promise.all(OPEN.map((s) => ctx.db.query("waitlist_entries").withIndex("by_location_and_status", (q) => q.eq("locationId", locationId).eq("status", s)).collect()));
  return [...a, ...o];
}

export const list = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return null;
    const [entries, rooms] = await Promise.all([
      openEntries(ctx, locationId),
      ctx.db.query("rooms").withIndex("by_location", (q) => q.eq("locationId", locationId)).collect(),
    ]);
    const vacant = rooms.filter((x) => x.status === "available");
    // Occupied apartments whose resident gave notice, soonest first
    const upcoming = rooms
      .filter((x) => x.status === "occupied" && x.plannedMoveOut)
      .sort((a, b) => a.plannedMoveOut!.localeCompare(b.plannedMoveOut!));
    const rows = await Promise.all(
      entries.sort(byPriority).map(async (e, i) => {
        const lead = await ctx.db.get(e.leadId);
        const offered = e.offeredRoomId ? await ctx.db.get(e.offeredRoomId) : null;
        return {
          ...e,
          position: i + 1,
          name: lead ? fullName(lead) : "Unknown",
          stage: lead?.stage ?? null,
          phone: lead?.phone ?? lead?.poaPhone ?? null,
          email: lead?.email ?? lead?.poaEmail ?? null,
          offeredRoom: offered ? offered.roomNumber : null,
          matchingRooms: e.status === "active" ? vacant.filter((r) => matches(r, e)).map((r) => ({ _id: r._id, roomNumber: r.roomNumber })) : [],
          upcomingRooms: e.status === "active" ? upcoming.filter((r) => matches(r, e)).map((r) => ({ _id: r._id, roomNumber: r.roomNumber, plannedMoveOut: r.plannedMoveOut! })) : [],
        };
      }),
    );
    return { locationId, canEdit: await canEditBoard(ctx, user), rows, upcomingCount: upcoming.length, depositsHeldCents: entries.reduce((s, e) => s + (e.depositPaidOn && !e.depositRefundedOn ? e.depositCents ?? 0 : 0), 0) };
  },
});

/** Prospects at the community who can join the waitlist (not residents, not already waiting). */
export const candidates = query({
  args: { locationId: v.id("locations") },
  handler: async (ctx, { locationId }) => {
    const user = await getCurrentUser(ctx);
    if (!user || !canAccessLocation(user, locationId)) return [];
    const waiting = new Set((await openEntries(ctx, locationId)).map((e) => e.leadId));
    const stages = ["inquiry", "tour", "application", "approved"] as const;
    const leads = (await Promise.all(stages.map((s) => ctx.db.query("leads").withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", s)).collect()))).flat();
    return leads.filter((l) => !waiting.has(l._id) && !l.lostAt).map((l) => ({ _id: l._id, name: fullName(l), stage: l.stage })).sort((a, b) => a.name.localeCompare(b.name));
  },
});

/** Waitlist status for one lead, shown on their record. */
export const forLead = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, { leadId }) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const lead = await ctx.db.get(leadId);
    if (!lead?.locationId || !canAccessLocation(user, lead.locationId)) return null;
    const entry = (await ctx.db.query("waitlist_entries").withIndex("by_lead", (q) => q.eq("leadId", leadId)).collect()).find((e) => e.status === "active" || e.status === "offered");
    if (!entry) return { entry: null };
    const all = (await openEntries(ctx, entry.locationId)).sort(byPriority);
    return { entry, position: all.findIndex((e) => e._id === entry._id) + 1, total: all.length };
  },
});

const prefs = {
  roomTypes: v.array(v.string()),
  wings: v.array(v.string()),
  desiredBy: v.optional(v.string()),
  notes: v.optional(v.string()),
  depositCents: v.optional(v.number()),
  depositPaidOn: v.optional(v.string()),
};

function checkPrefs(a: { desiredBy?: string; depositCents?: number; depositPaidOn?: string }) {
  if (!isDate(a.desiredBy) || !isDate(a.depositPaidOn)) fail("BAD_REQUEST", "Use a valid date");
  if (a.depositCents !== undefined && (!Number.isInteger(a.depositCents) || a.depositCents < 0)) fail("BAD_REQUEST", "Enter a valid deposit");
  if (a.depositPaidOn && !a.depositCents) fail("BAD_REQUEST", "Enter the deposit amount");
}

export const add = mutation({
  args: { leadId: v.id("leads"), ...prefs },
  handler: async (ctx, args) => {
    const user = await requireEditor(ctx);
    checkPrefs(args);
    const lead = await ctx.db.get(args.leadId);
    if (!lead) return fail("NOT_FOUND", "Lead not found");
    if (!lead.locationId || !canAccessLocation(user, lead.locationId)) return fail("FORBIDDEN", "You don't have access to this lead");
    if (lead.stage === "moved_in" || lead.stage === "moved_out") fail("BAD_REQUEST", "Residents can't join the waitlist");
    const existing = await ctx.db.query("waitlist_entries").withIndex("by_lead", (q) => q.eq("leadId", args.leadId)).collect();
    if (existing.some((e) => e.status === "active" || e.status === "offered")) fail("CONFLICT", "Already on the waitlist");
    const locationId = lead.locationId;
    const open = await openEntries(ctx, locationId);
    const rank = open.reduce((m, e) => Math.max(m, e.rank), 0) + 1;
    const id = await ctx.db.insert("waitlist_entries", {
      leadId: args.leadId, locationId, status: "active", rank, roomTypes: args.roomTypes, wings: args.wings,
      desiredBy: args.desiredBy || undefined, notes: args.notes?.trim() || undefined, addedOn: todayUtc(),
      depositCents: args.depositCents || undefined, depositPaidOn: args.depositPaidOn || undefined,
    });
    await logAction(ctx, { action: "create", resourceType: "waitlist", resourceId: id, resourceLabel: fullName(lead), leadId: args.leadId, description: `Added to the waitlist at #${open.length + 1}` });
    return id;
  },
});

async function requireEntry(ctx: Parameters<typeof requireEditor>[0], user: Doc<"users">, id: Id<"waitlist_entries">) {
  const entry = await ctx.db.get(id);
  if (!entry) return fail("NOT_FOUND", "Waitlist entry not found");
  if (!canAccessLocation(user, entry.locationId)) fail("FORBIDDEN", "You don't have access to this community");
  return entry;
}

export const update = mutation({
  args: { id: v.id("waitlist_entries"), ...prefs, depositRefundedOn: v.optional(v.string()) },
  handler: async (ctx, { id, ...args }) => {
    const user = await requireEditor(ctx);
    checkPrefs(args);
    if (!isDate(args.depositRefundedOn)) fail("BAD_REQUEST", "Use a valid date");
    await requireEntry(ctx, user, id);
    await ctx.db.patch(id, {
      roomTypes: args.roomTypes, wings: args.wings, desiredBy: args.desiredBy || undefined, notes: args.notes?.trim() || undefined,
      depositCents: args.depositCents || undefined, depositPaidOn: args.depositPaidOn || undefined, depositRefundedOn: args.depositRefundedOn || undefined,
    });
    return null;
  },
});

export const move = mutation({
  args: { id: v.id("waitlist_entries"), dir: v.union(v.literal("up"), v.literal("down")) },
  handler: async (ctx, { id, dir }) => {
    const user = await requireEditor(ctx);
    const entry = await requireEntry(ctx, user, id);
    const pair = swapTarget(await openEntries(ctx, entry.locationId), id, dir);
    if (!pair) return null;
    const [a, b] = pair;
    // Equal ranks fall back to date order, so give them distinct values when swapping
    const [ra, rb] = a.rank === b.rank ? (dir === "up" ? [b.rank - 0.5, b.rank] : [b.rank + 0.5, b.rank]) : [b.rank, a.rank];
    await ctx.db.patch(a._id, { rank: ra });
    await ctx.db.patch(b._id, { rank: rb });
    return null;
  },
});

/** Offer a vacant apartment: holds it for the lead until a date. */
export const offer = mutation({
  args: { id: v.id("waitlist_entries"), roomId: v.id("rooms"), holdUntil: v.string() },
  handler: async (ctx, args) => {
    const user = await requireEditor(ctx);
    const entry = await requireEntry(ctx, user, args.id);
    if (entry.status !== "active") fail("CONFLICT", "This person already has an offer");
    const room = await accessibleRoom(ctx, user, args.roomId);
    if (room.locationId !== entry.locationId) fail("BAD_REQUEST", "That apartment is at another community");
    if (room.status !== "available") fail("CONFLICT", `Apt ${room.roomNumber} is no longer vacant`);
    const today = todayUtc();
    if (!isDate(args.holdUntil) || args.holdUntil < today) fail("BAD_REQUEST", "Hold until today or later");
    await ctx.db.patch(room._id, { status: "reserved", holdLeadId: entry.leadId, holdUntil: args.holdUntil, statusChangedOn: today, updatedBy: user._id });
    await ctx.db.patch(entry._id, { status: "offered", offeredRoomId: room._id, offeredAt: new Date().toISOString(), offerEmailSentAt: undefined, offerEmailTo: undefined });
    const lead = await ctx.db.get(entry.leadId);
    await ctx.db.insert("activities", { leadId: entry.leadId, userId: user._id, type: "note", content: `Offered Apt ${room.roomNumber}, held until ${args.holdUntil}` });
    await logAction(ctx, { action: "update", resourceType: "waitlist", resourceId: entry._id, resourceLabel: lead ? fullName(lead) : undefined, leadId: entry.leadId, description: `Offered Apt ${room.roomNumber} until ${args.holdUntil}` });
    return null;
  },
});

/** Offer turned down: release the hold and put them back in line at the same spot. */
export const declineOffer = mutation({
  args: { id: v.id("waitlist_entries") },
  handler: async (ctx, { id }) => {
    const user = await requireEditor(ctx);
    const entry = await requireEntry(ctx, user, id);
    if (entry.status !== "offered") fail("CONFLICT", "There's no open offer");
    const room = entry.offeredRoomId ? await ctx.db.get(entry.offeredRoomId) : null;
    if (room && room.status === "reserved" && room.holdLeadId === entry.leadId) {
      await ctx.db.patch(room._id, { status: "available", holdLeadId: undefined, holdUntil: undefined, statusChangedOn: todayUtc() });
    }
    await ctx.db.patch(id, { status: "active", offeredRoomId: undefined, offeredAt: undefined, offerEmailSentAt: undefined, offerEmailTo: undefined });
    await ctx.db.insert("activities", { leadId: entry.leadId, userId: user._id, type: "note", content: `Declined offer of Apt ${room?.roomNumber ?? ""}`.trim() });
    return null;
  },
});

export const remove = mutation({
  args: { id: v.id("waitlist_entries"), reason: v.string() },
  handler: async (ctx, { id, reason }) => {
    const user = await requireEditor(ctx);
    const entry = await requireEntry(ctx, user, id);
    if (entry.status === "offered") fail("BAD_REQUEST", "Mark the offer declined first");
    const why = reason.trim();
    if (!why) fail("BAD_REQUEST", "Give a reason");
    await ctx.db.patch(id, { status: "removed", removedReason: why, closedOn: todayUtc() });
    await logAction(ctx, { action: "delete", resourceType: "waitlist", resourceId: id, leadId: entry.leadId, description: `Removed from the waitlist: ${why}` });
    return null;
  },
});
