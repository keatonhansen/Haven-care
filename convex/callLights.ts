import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { opsMutation as mutation, opsQuery as query } from "./residentServer";
import type { MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { logAction } from "./auditLog.ts";
import { fail } from "./maintenanceAccess.ts";
import { isFeatureOn, requireFeature } from "./featureGuard.ts";
import { requireScope, staffScope } from "./frontDeskAccess.ts";
import { can } from "./permissionGuard.ts";
import {
  LIMITS, MAX_OPEN, MAX_REPORT_DAYS, MAX_REPORT_ROWS, MAX_WAIT_MINUTES,
  REASON_LABELS, SOURCE_LABELS, durationLabel, reasonValidator, sourceValidator, validatePastCall, waitSeconds,
} from "./callLightLogic.ts";

// Fixing or deleting a logged call needs "manage" (the people who review response times).
const DAY_MS = 86_400_000;
const RECENT_ANSWERED = 15;

const trimmed = (s: string | undefined) => (s?.trim() ? s.trim() : undefined);
const fullName = (r: Pick<Doc<"leads">, "firstName" | "lastName">) => `${r.firstName} ${r.lastName}`.trim();

function checkNotes(notes: string | undefined) {
  if ((notes?.trim().length ?? 0) > LIMITS.notes) fail("BAD_REQUEST", `Keep notes under ${LIMITS.notes} characters`);
}

/** Works out who called: a current resident, or just a room number. */
async function caller(ctx: MutationCtx, locationId: Id<"locations">, leadId: Id<"leads"> | undefined, room: string | undefined) {
  const roomText = trimmed(room);
  if (roomText && roomText.length > 20) fail("BAD_REQUEST", "Keep the room number short");
  if (!leadId) {
    if (!roomText) return fail("BAD_REQUEST", "Choose the resident or enter a room number");
    return { leadId: undefined, residentName: `Room ${roomText}`, room: roomText };
  }
  const lead = await ctx.db.get("leads", leadId);
  if (!lead || lead.locationId !== locationId || lead.stage !== "moved_in") return fail("BAD_REQUEST", "That resident isn't living at this community");
  return { leadId: lead._id, residentName: fullName(lead), room: roomText ?? lead.unitNumber ?? undefined };
}

// ─── Queries ─────────────────────────────────────────────────────────────────

/** Live board: calls still waiting (oldest first) and the latest answered ones. */
export const board = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const scope = await staffScope(ctx, args.locationId);
    if (!scope) return null;
    const { locationId } = scope;
    if (!(await isFeatureOn(ctx, locationId, "call_lights"))) return null;
    const [open, answered] = await Promise.all([
      ctx.db.query("call_lights")
        .withIndex("by_location_and_status", (q) => q.eq("locationId", locationId).eq("status", "open"))
        .take(MAX_OPEN),
      ctx.db.query("call_lights")
        .withIndex("by_location_and_status", (q) => q.eq("locationId", locationId).eq("status", "answered"))
        .order("desc")
        .take(RECENT_ANSWERED),
    ]);
    open.sort((a, b) => a.calledAt.localeCompare(b.calledAt));
    // The status index orders answered calls by creation, so re-sort by answer time.
    answered.sort((a, b) => (b.answeredAt ?? "").localeCompare(a.answeredAt ?? ""));
    return { locationId, open, answered, myUserId: scope.user._id, canManage: await can(ctx, scope.user, "call_lights", "manage") };
  },
});

/** Answered calls in a date range, trimmed to what the report needs. */
export const report = query({
  args: { locationId: v.optional(v.id("locations")), startIso: v.string(), endIso: v.string() },
  handler: async (ctx, args) => {
    const scope = await staffScope(ctx, args.locationId);
    if (!scope) return null;
    if (!(await isFeatureOn(ctx, scope.locationId, "call_lights"))) return null;
    const start = Date.parse(args.startIso);
    const end = Date.parse(args.endIso);
    if (Number.isNaN(start) || Number.isNaN(end) || end <= start) fail("BAD_REQUEST", "Invalid date range");
    if (end - start > (MAX_REPORT_DAYS + 1) * DAY_MS) fail("BAD_REQUEST", `Reports cover at most ${MAX_REPORT_DAYS} days`);
    const rows = await ctx.db.query("call_lights")
      .withIndex("by_location_and_calledAt", (q) => q.eq("locationId", scope.locationId).gte("calledAt", args.startIso).lt("calledAt", args.endIso))
      .take(MAX_REPORT_ROWS + 1);
    const answered = rows.slice(0, MAX_REPORT_ROWS).flatMap((r) =>
      r.status === "answered" && r.responseSeconds !== undefined
        ? [{ calledAt: r.calledAt, responseSeconds: r.responseSeconds, leadId: r.leadId, residentName: r.residentName, answeredByName: r.answeredByName, reason: r.reason }]
        : [],
    );
    return { locationId: scope.locationId, rows: answered, truncated: rows.length > MAX_REPORT_ROWS };
  },
});

/** Every call in a range, newest first, for the history list. */
export const history = query({
  args: { locationId: v.optional(v.id("locations")), startIso: v.string(), endIso: v.string(), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const scope = await staffScope(ctx, args.locationId);
    if (!scope) return { page: [], isDone: true, continueCursor: "" };
    if (!(await isFeatureOn(ctx, scope.locationId, "call_lights"))) return { page: [], isDone: true, continueCursor: "" };
    return await ctx.db.query("call_lights")
      .withIndex("by_location_and_calledAt", (q) => q.eq("locationId", scope.locationId).gte("calledAt", args.startIso).lt("calledAt", args.endIso))
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

// ─── Mutations ───────────────────────────────────────────────────────────────

const callerFields = {
  locationId: v.optional(v.id("locations")),
  leadId: v.optional(v.id("leads")),
  room: v.optional(v.string()),
  source: sourceValidator,
};

/** A light just went on: start the clock. */
export const start = mutation({
  args: callerFields,
  handler: async (ctx, args) => {
    const { user, locationId } = await requireScope(ctx, args.locationId);
    await requireFeature(ctx, locationId, "call_lights");
    const who = await caller(ctx, locationId, args.leadId, args.room);
    const open = await ctx.db.query("call_lights")
      .withIndex("by_location_and_status", (q) => q.eq("locationId", locationId).eq("status", "open"))
      .take(MAX_OPEN);
    if (open.length >= MAX_OPEN) fail("BAD_REQUEST", "Too many open calls. Answer the waiting calls first.");
    const same = open.find((c) => (who.leadId ? c.leadId === who.leadId : !c.leadId && c.room === who.room));
    if (same) return fail("CONFLICT", `${who.residentName} already has a call waiting`);
    const id = await ctx.db.insert("call_lights", {
      locationId, ...who, source: args.source, status: "open", calledAt: new Date().toISOString(),
      enteredLater: false, loggedById: user._id, loggedByName: user.name ?? "Staff",
    });
    await logAction(ctx, {
      action: "create", resourceType: "call_light", resourceId: id, resourceLabel: who.residentName,
      description: `Call light on for ${who.residentName} (${SOURCE_LABELS[args.source]})`, leadId: who.leadId,
    });
    return id;
  },
});

/** Staff reached the resident: stop the clock. */
export const answer = mutation({
  args: { id: v.id("call_lights"), reason: v.optional(reasonValidator), notes: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const row = await ctx.db.get("call_lights", args.id);
    if (!row) return fail("NOT_FOUND", "Call not found");
    const { user } = await requireScope(ctx, row.locationId);
    await requireFeature(ctx, row.locationId, "call_lights");
    if (row.status === "answered") return { responseSeconds: row.responseSeconds ?? 0, alreadyAnswered: true };
    checkNotes(args.notes);
    const answeredAt = new Date().toISOString();
    const responseSeconds = waitSeconds(row.calledAt, answeredAt);
    // A call left open for hours was almost certainly answered and never closed.
    const tooLong = responseSeconds > MAX_WAIT_MINUTES * 60;
    await ctx.db.patch("call_lights", row._id, {
      status: "answered", answeredAt, responseSeconds, reason: args.reason, notes: trimmed(args.notes),
      answeredById: user._id, answeredByName: user.name ?? "Staff",
    });
    await logAction(ctx, {
      action: "update", resourceType: "call_light", resourceId: row._id, resourceLabel: row.residentName,
      description: `Answered call light for ${row.residentName} after ${durationLabel(responseSeconds)}${args.reason ? ` (${REASON_LABELS[args.reason]})` : ""}${tooLong ? ", longer than normal" : ""}`,
      leadId: row.leadId,
    });
    return { responseSeconds, alreadyAnswered: false };
  },
});

/** Enter a call after the fact, for example from the nurse call system printout. */
export const logPast = mutation({
  args: {
    ...callerFields,
    calledAt: v.string(),
    answeredAt: v.string(),
    reason: v.optional(reasonValidator),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user, locationId } = await requireScope(ctx, args.locationId);
    await requireFeature(ctx, locationId, "call_lights");
    const problem = validatePastCall(args.calledAt, args.answeredAt, Date.now());
    if (problem) fail("BAD_REQUEST", problem);
    checkNotes(args.notes);
    const who = await caller(ctx, locationId, args.leadId, args.room);
    const calledAt = new Date(args.calledAt).toISOString();
    const answeredAt = new Date(args.answeredAt).toISOString();
    const responseSeconds = waitSeconds(calledAt, answeredAt);
    const name = user.name ?? "Staff";
    const id = await ctx.db.insert("call_lights", {
      locationId, ...who, source: args.source, status: "answered", calledAt, answeredAt, responseSeconds,
      reason: args.reason, notes: trimmed(args.notes), enteredLater: true,
      loggedById: user._id, loggedByName: name, answeredById: user._id, answeredByName: name,
    });
    await logAction(ctx, {
      action: "create", resourceType: "call_light", resourceId: id, resourceLabel: who.residentName,
      description: `Entered a past call for ${who.residentName}: answered after ${durationLabel(responseSeconds)}`, leadId: who.leadId,
    });
    return id;
  },
});

export const remove = mutation({
  args: { id: v.id("call_lights") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get("call_lights", args.id);
    if (!row) return fail("NOT_FOUND", "Call not found");
    const { user } = await requireScope(ctx, row.locationId);
    await requireFeature(ctx, row.locationId, "call_lights");
    // Anyone can clear a light pressed by mistake right away; older calls need a manager.
    const ownFreshOpen = row.status === "open" && row.loggedById === user._id;
    if (!ownFreshOpen && !(await can(ctx, user, "call_lights", "manage"))) fail("FORBIDDEN", "Only nursing and administrators can delete logged calls");
    await ctx.db.delete("call_lights", row._id);
    await logAction(ctx, {
      action: "delete", resourceType: "call_light", resourceId: row._id, resourceLabel: row.residentName,
      before: { residentName: row.residentName, calledAt: row.calledAt, responseSeconds: row.responseSeconds ?? null },
      description: `Deleted call light entry for ${row.residentName}`, leadId: row.leadId,
    });
    return null;
  },
});
