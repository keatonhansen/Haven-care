import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, getCurrentUser, resolveLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { canEditMaintenance, fail, requireUser } from "./maintenanceAccess.ts";
import { TURNOVER_STEPS, checklistProgress, isStepKey, validateStep } from "./turnoverLogic.ts";

type TurnoverRoom = Doc<"rooms"> & { locationId: Id<"locations"> };

/** Which turnover a room is in. Older rooms set to Turnover before the start day was kept use the status date. */
export const turnoverKey = (room: Doc<"rooms">) => room.turnoverSince ?? room.statusChangedOn ?? "unknown";

export function findChecklist(ctx: QueryCtx, room: Doc<"rooms">) {
  return ctx.db
    .query("turnover_checklists")
    .withIndex("by_room_and_since", (q) => q.eq("roomId", room._id).eq("turnoverSince", turnoverKey(room)))
    .unique();
}

/** Checklist progress for each apartment in Turnover, for the census board. */
export async function progressByRoom(ctx: QueryCtx, rooms: Doc<"rooms">[]) {
  const turning = rooms.filter((r) => r.status === "maintenance");
  const lists = await Promise.all(turning.map((r) => findChecklist(ctx, r)));
  return new Map(turning.map((r, i) => [r._id, checklistProgress(lists[i]?.steps)]));
}

async function turnoverRoom(ctx: QueryCtx | MutationCtx, user: Doc<"users">, roomId: Id<"rooms">): Promise<TurnoverRoom> {
  const room = await ctx.db.get("rooms", roomId);
  if (!room) return fail("NOT_FOUND", "Apartment not found");
  if (!room.locationId || !canAccessLocation(user, room.locationId)) return fail("FORBIDDEN", "You don't have access to that community");
  if (room.status !== "maintenance") return fail("BAD_REQUEST", `Apt ${room.roomNumber} isn't in turnover`);
  return { ...room, locationId: room.locationId };
}

/** Apartments in Turnover with their checklists. */
export const list = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return { locationId: null, units: [] };
    const rooms = await ctx.db.query("rooms").withIndex("by_location", (q) => q.eq("locationId", locationId)).collect();
    const turning = rooms
      .filter((r) => r.status === "maintenance")
      .sort((a, b) => a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true }));
    const lists = await Promise.all(turning.map((r) => findChecklist(ctx, r)));
    const editor = canEditMaintenance(user);
    return {
      locationId,
      units: turning.map((r, i) => {
        const steps = lists[i]?.steps ?? {};
        return {
          roomId: r._id, roomNumber: r.roomNumber, wing: r.wing ?? null, roomType: r.roomType,
          turnoverSince: r.turnoverSince ?? r.statusChangedOn ?? null, readyOn: r.readyOn ?? null,
          steps: Object.fromEntries(Object.entries(steps).map(([k, s]) => [k, {
            on: s.on, by: s.by, tempF: s.tempF, note: s.note, canUndo: editor || s.byId === user._id,
          }])),
          ...checklistProgress(steps),
        };
      }),
    };
  },
});

export const completeStep = mutation({
  args: { roomId: v.id("rooms"), step: v.string(), tempF: v.optional(v.number()), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const room = await turnoverRoom(ctx, user, args.roomId);
    const note = args.note?.trim() || undefined;
    const err = validateStep(args.step, args.tempF, note);
    if (err) fail("BAD_REQUEST", err);
    const entry = { on: new Date().toISOString(), by: user.name ?? "Staff", byId: user._id, tempF: args.tempF, note };
    const existing = await findChecklist(ctx, room);
    const steps = { ...(existing?.steps ?? {}), [args.step]: entry };
    if (existing) await ctx.db.patch("turnover_checklists", existing._id, { steps });
    else await ctx.db.insert("turnover_checklists", { roomId: room._id, locationId: room.locationId, turnoverSince: turnoverKey(room), roomNumber: room.roomNumber, steps });
    const { ready } = checklistProgress(steps);
    if (ready && !checklistProgress(existing?.steps).ready) {
      await logAction(ctx, {
        action: "update", resourceType: "turnover_checklist", resourceId: room._id, resourceLabel: `Apt ${room.roomNumber}`,
        description: `Apt ${room.roomNumber} make-ready checklist complete: ready for move-in`,
      });
    }
    return { ready };
  },
});

export const undoStep = mutation({
  args: { roomId: v.id("rooms"), step: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const room = await turnoverRoom(ctx, user, args.roomId);
    if (!isStepKey(args.step)) return fail("BAD_REQUEST", "Unknown step");
    const existing = await findChecklist(ctx, room);
    const done = existing?.steps[args.step];
    if (!existing || !done) return null;
    if (done.byId !== user._id && !canEditMaintenance(user)) fail("FORBIDDEN", "Only the person who checked it or maintenance staff can undo it");
    const steps = { ...existing.steps };
    delete steps[args.step];
    await ctx.db.patch("turnover_checklists", existing._id, { steps });
    const label = TURNOVER_STEPS.find((s) => s.key === args.step)?.label ?? args.step;
    await logAction(ctx, {
      action: "update", resourceType: "turnover_checklist", resourceId: room._id, resourceLabel: `Apt ${room.roomNumber}`,
      before: { [args.step]: done.by }, description: `Unchecked "${label}" on Apt ${room.roomNumber}`,
    });
    return null;
  },
});
