import { internalMutation } from "./_generated/server";
import { mutation, query } from "./residentServer";
import type { MutationCtx } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { internal } from "./_generated/api";
import { canAccessLocation, getCurrentUser, isCorporate } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { logTurnoverEnd } from "./rooms.ts";
import { isTestResident, looksLikeTestName, purgeResidentBatch } from "./residentPurge.ts";

const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};
const todayUtc = () => new Date().toISOString().slice(0, 10);
// Records deleted per transaction, well under Convex's per-mutation write limit
const PURGE_BATCH = 1500;
const MAX_REMOVE = 200;

async function requireCleaner(ctx: MutationCtx, admin: boolean) {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Please sign in");
  const allowed = admin ? ["corporate", "admin"] : ["corporate", "admin", "nursing", "clinical"];
  if (!allowed.includes(user.role ?? "")) {
    fail("FORBIDDEN", admin ? "Only an administrator can remove residents" : "You don't have permission to fix records");
  }
  return user;
}

async function roomInScope(ctx: MutationCtx, user: Doc<"users">, roomId: Id<"rooms">) {
  const room = await ctx.db.get(roomId);
  if (!room) return fail("NOT_FOUND", "Apartment not found");
  if (!canAccessLocation(user, room.locationId)) fail("FORBIDDEN", "That apartment is at another community");
  return room;
}

/** Links a resident to an apartment and marks it occupied. */
export const linkResident = mutation({
  args: { roomId: v.id("rooms"), leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await requireCleaner(ctx, false);
    const room = await roomInScope(ctx, user, args.roomId);
    const lead = await ctx.db.get(args.leadId);
    if (!lead || lead.stage !== "moved_in") return fail("BAD_REQUEST", "Pick a current resident");
    if (lead.locationId !== room.locationId) fail("BAD_REQUEST", "That resident lives at another community");
    if (room.currentLeadId && room.currentLeadId !== lead._id) fail("CONFLICT", `Apt ${room.roomNumber} already has a resident`);
    const other = await ctx.db.query("rooms").withIndex("by_current_lead", (q) => q.eq("currentLeadId", lead._id)).first();
    if (other && other._id !== room._id) fail("CONFLICT", `${lead.firstName} is already in Apt ${other.roomNumber}`);

    const today = todayUtc();
    await logTurnoverEnd(ctx, room, "occupied", today);
    await ctx.db.patch(room._id, {
      status: "occupied",
      currentLeadId: lead._id,
      holdLeadId: undefined, holdUntil: undefined, turnoverSince: undefined, readyOn: undefined,
      // The name note was only a stand-in until the resident was linked
      notes: room.notes && room.status === "occupied" && !room.currentLeadId ? undefined : room.notes,
      ...(room.status !== "occupied" && { statusChangedOn: today }),
      updatedBy: user._id,
    });
    if (lead.unitNumber !== room.roomNumber) await ctx.db.patch(lead._id, { unitNumber: room.roomNumber });
    await logAction(ctx, {
      action: "update", resourceType: "room", resourceId: room._id, resourceLabel: `Apt ${room.roomNumber}`,
      description: `Linked ${lead.firstName} ${lead.lastName} to Apt ${room.roomNumber} from Data Health`, leadId: lead._id,
    });
    return null;
  },
});

/** An apartment marked occupied with nobody in it goes back to vacant. */
export const markVacant = mutation({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, args) => {
    const user = await requireCleaner(ctx, false);
    const room = await roomInScope(ctx, user, args.roomId);
    if (room.currentLeadId) fail("BAD_REQUEST", "Move the resident out from the apartment board instead");
    await logTurnoverEnd(ctx, room, "available", todayUtc());
    await ctx.db.patch(room._id, {
      status: "available", notes: undefined, holdLeadId: undefined, holdUntil: undefined,
      turnoverSince: undefined, readyOn: undefined, statusChangedOn: todayUtc(), updatedBy: user._id,
    });
    await logAction(ctx, {
      action: "update", resourceType: "room", resourceId: room._id, resourceLabel: `Apt ${room.roomNumber}`,
      description: `Marked Apt ${room.roomNumber} vacant from Data Health (no resident was linked)`,
    });
    return null;
  },
});

/** Choices for the "link a resident" and "remove test residents" pickers. */
export const cleanupOptions = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user || !["corporate", "admin", "nursing", "clinical"].includes(user.role ?? "")) return null;
    const leads = isCorporate(user)
      ? await ctx.db.query("leads").take(5000)
      : user.locationId
        ? await ctx.db.query("leads").withIndex("by_location", (q) => q.eq("locationId", user.locationId)).take(5000)
        : [];
    const rooms = isCorporate(user)
      ? await ctx.db.query("rooms").take(2000)
      : user.locationId
        ? await ctx.db.query("rooms").withIndex("by_location", (q) => q.eq("locationId", user.locationId)).take(2000)
        : [];
    const queued = new Set((await ctx.db.query("resident_removals").take(1000)).map((r) => r.leadId));
    const roomByLead = new Map(rooms.filter((r) => r.currentLeadId).map((r) => [r.currentLeadId, r.roomNumber]));
    const name = (l: Doc<"leads">) => `${l.firstName} ${l.lastName}`.trim();
    return {
      canRemove: user.role === "corporate" || user.role === "admin",
      residents: leads
        .filter((l) => l.stage === "moved_in")
        .map((l) => ({ _id: l._id, name: name(l), locationId: l.locationId ?? null, roomNumber: roomByLead.get(l._id) ?? null }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      vacantRooms: rooms
        .filter((r) => r.status !== "occupied" && !r.currentLeadId)
        .map((r) => ({ _id: r._id, roomNumber: r.roomNumber, locationId: r.locationId ?? null }))
        .sort((a, b) => a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true })),
      // Flagged test records first, then names that look like practice entries
      testCandidates: leads
        .filter((l) => !queued.has(l._id) && (isTestResident(l) || looksLikeTestName(l)))
        .map((l) => ({ _id: l._id, name: name(l), stage: l.stage, flagged: isTestResident(l) }))
        .sort((a, b) => Number(b.flagged) - Number(a.flagged) || a.name.localeCompare(b.name)),
      removing: queued.size,
    };
  },
});

/**
 * Permanently removes residents and everything tied to them. Runs in the background in batches,
 * so even residents with years of charting finish without hitting limits.
 */
export const removeResidents = mutation({
  args: { leadIds: v.array(v.id("leads")), confirmText: v.string() },
  handler: async (ctx, args): Promise<number> => {
    const user = await requireCleaner(ctx, true);
    if (args.confirmText.trim().toUpperCase() !== "DELETE") fail("BAD_REQUEST", 'Type DELETE to confirm');
    if (args.leadIds.length === 0) return 0;
    if (args.leadIds.length > MAX_REMOVE) fail("BAD_REQUEST", `Remove at most ${MAX_REMOVE} at a time`);
    const now = new Date().toISOString();
    let queued = 0;
    for (const id of args.leadIds) {
      const lead = await ctx.db.get(id);
      if (!lead || !canAccessLocation(user, lead.locationId)) continue;
      const already = await ctx.db.query("resident_removals").withIndex("by_lead", (q) => q.eq("leadId", id)).first();
      if (already) continue;
      await ctx.db.insert("resident_removals", { leadId: id, requestedAt: now, requestedBy: user._id });
      await logAction(ctx, {
        action: "delete", resourceType: "lead", resourceId: id, resourceLabel: `${lead.firstName} ${lead.lastName}`,
        description: `Removed ${lead.firstName} ${lead.lastName} and all their records (data cleanup)`,
      });
      queued++;
    }
    if (queued > 0) await ctx.scheduler.runAfter(0, internal.dataCleanup.purgeQueued, {});
    return queued;
  },
});

/** Background worker: deletes one batch, then reschedules itself until the queue is empty. */
export const purgeQueued = internalMutation({
  args: {},
  handler: async (ctx): Promise<null> => {
    const next = await ctx.db.query("resident_removals").first();
    if (!next) return null; // queue empty: stop
    const done = await purgeResidentBatch(ctx, next.leadId, PURGE_BATCH);
    if (done) await ctx.db.delete(next._id);
    // Either this resident has more records, or there's another resident queued
    await ctx.scheduler.runAfter(0, internal.dataCleanup.purgeQueued, {});
    return null;
  },
});
