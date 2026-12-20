import { ConvexError, v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, resolveLocation } from "./locationScope";
import { logAction } from "./auditLog";
import { leaveKindValidator } from "./residentLeavesValidators";
import {
  LEAVE_LABELS, READMIT_DAYS, hospitalTrend, isDay, monthBuckets, openChecks, overlaps, validateEnd, validateLeave,
} from "./residentLeavesLogic";

import { can } from "./permissionGuard";

const MAX_OUT = 300;
const MAX_RANGE = 2000;
const MAX_CENSUS = 1000;
const LOOKBACK_MS = 90 * 86_400_000;
/** Returned residents stay on the follow-up list this long if their checklist is unfinished. */
const FOLLOW_UP_DAYS = 30;

function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

async function requireStaff(ctx: QueryCtx | MutationCtx, requested?: Id<"locations">) {
  const user = await getCurrentUser(ctx);
  if (!user) fail("UNAUTHENTICATED", "Please sign in");
  // Care staff and the front desk (who sign residents out) can log leaves
  if (!(await can(ctx, user, "hospital_stays", "edit"))) fail("FORBIDDEN", "Hospital stays are for care staff and administrators");
  const locationId = await resolveLocation(ctx, user, requested);
  if (!locationId) fail("BAD_REQUEST", "Choose a community");
  return { user, locationId };
}

async function requireLeave(ctx: MutationCtx, leaveId: Id<"resident_leaves">) {
  const row = await ctx.db.get("resident_leaves", leaveId);
  if (!row) fail("NOT_FOUND", "Hospital stay or leave not found");
  const { user } = await requireStaff(ctx, row.locationId);
  return { row, user };
}

async function viewerLocation(ctx: QueryCtx, requested?: Id<"locations">) {
  const user = await getCurrentUser(ctx);
  if (!user || !(await can(ctx, user, "hospital_stays", "edit"))) return null;
  const locationId = await resolveLocation(ctx, user, requested);
  return locationId ? { user, locationId } : null;
}

const trimOrUndefined = (s: string | undefined) => (s?.trim() ? s.trim() : undefined);
const label = (row: Pick<Doc<"resident_leaves">, "kind" | "residentName">) => `${LEAVE_LABELS[row.kind]} – ${row.residentName}`;

// ─── Shared helpers for other features (census, med pass, care charting) ─────

export type AwayInfo = { kind: Doc<"resident_leaves">["kind"]; outAt: string; endedAt: string | null; expectedReturn: string | null };

/**
 * Leaves that overlap [startIso, endIso) for the given residents, keyed by resident.
 * Reads each community's current leaves plus ones that began in the last 90 days.
 */
export async function leavesDuring(
  ctx: QueryCtx,
  residents: Pick<Doc<"leads">, "_id" | "locationId">[],
  startIso: string,
  endIso: string,
): Promise<Map<Id<"leads">, Doc<"resident_leaves">[]>> {
  const wanted = new Set(residents.map((r) => r._id));
  const locations = [...new Set(residents.flatMap((r) => (r.locationId ? [r.locationId] : [])))];
  const from = new Date(Date.parse(startIso) - LOOKBACK_MS).toISOString();
  const lists = await Promise.all(locations.flatMap((loc) => [
    ctx.db.query("resident_leaves").withIndex("by_location_and_status", (q) => q.eq("locationId", loc).eq("status", "out")).take(MAX_OUT),
    ctx.db.query("resident_leaves").withIndex("by_location_and_out", (q) => q.eq("locationId", loc).gte("outAt", from).lt("outAt", endIso)).take(MAX_RANGE),
  ]));
  const out = new Map<Id<"leads">, Doc<"resident_leaves">[]>();
  const seen = new Set<Id<"resident_leaves">>();
  for (const row of lists.flat()) {
    if (seen.has(row._id) || !wanted.has(row.leadId) || !overlaps(row, startIso, endIso)) continue;
    seen.add(row._id);
    out.set(row.leadId, [...(out.get(row.leadId) ?? []), row]);
  }
  return out;
}

export const toAway = (row: Doc<"resident_leaves">): AwayInfo => ({
  kind: row.kind, outAt: row.outAt, endedAt: row.endedAt ?? null, expectedReturn: row.expectedReturn ?? null,
});

/** Residents out of the building right now at one community. */
export async function currentlyOut(ctx: QueryCtx, locationId: Id<"locations">) {
  const rows = await ctx.db.query("resident_leaves")
    .withIndex("by_location_and_status", (q) => q.eq("locationId", locationId).eq("status", "out"))
    .take(MAX_OUT);
  return new Map(rows.map((r) => [r.leadId, r]));
}

// ─── Queries ─────────────────────────────────────────────────────────────────

/** Who is out now, and who came back with return checks still open. */
export const overview = query({
  args: { locationId: v.optional(v.id("locations")), nowIso: v.string() },
  handler: async (ctx, args) => {
    const scope = await viewerLocation(ctx, args.locationId);
    if (!scope) return null;
    const { locationId, user } = scope;
    const since = new Date(Date.parse(args.nowIso) - FOLLOW_UP_DAYS * 86_400_000).toISOString();
    const [out, returned] = await Promise.all([
      ctx.db.query("resident_leaves").withIndex("by_location_and_status", (q) => q.eq("locationId", locationId).eq("status", "out")).take(MAX_OUT),
      ctx.db.query("resident_leaves").withIndex("by_location_and_status", (q) => q.eq("locationId", locationId).eq("status", "returned"))
        .order("desc").take(MAX_RANGE),
    ]);
    out.sort((a, b) => a.outAt.localeCompare(b.outAt));
    const followUp = returned
      .filter((r) => (r.endedAt ?? "") >= since && openChecks(r).length > 0)
      .sort((a, b) => (b.endedAt ?? "").localeCompare(a.endedAt ?? ""));
    return {
      locationId,
      out,
      followUp,
      inHospital: out.filter((r) => r.kind === "hospital" || r.kind === "er" || r.kind === "rehab").length,
      onLeave: out.filter((r) => r.kind === "leave").length,
      canCheck: await can(ctx, user, "hospital_return_checks", "edit"),
      canDelete: await can(ctx, user, "hospital_stays", "manage"),
    };
  },
});

/** Every stay and leave, newest first. */
export const history = query({
  args: { locationId: v.optional(v.id("locations")), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const scope = await viewerLocation(ctx, args.locationId);
    if (!scope) return { page: [], isDone: true, continueCursor: "" };
    return await ctx.db.query("resident_leaves")
      .withIndex("by_location_and_out", (q) => q.eq("locationId", scope.locationId))
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

/** Hospitalization rates by month for analytics and quality reviews. */
export const trend = query({
  args: {
    locationId: v.optional(v.id("locations")),
    today: v.string(),
    tzOffsetMinutes: v.number(),
    months: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    if (!isDay(args.today)) fail("BAD_REQUEST", "Invalid date");
    const user = await getCurrentUser(ctx);
    // Analytics viewers (billing, sales, marketing) can see rates too, besides anyone who can edit hospital stays
    const analyticsRoles = new Set(["billing", "sales", "marketing"]);
    if (!user) return null;
    const allowed = (await can(ctx, user, "hospital_stays", "edit")) || (!!user.role && analyticsRoles.has(user.role));
    if (!allowed) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return null;
    const count = Math.min(Math.max(Math.round(args.months ?? 6), 1), 12);
    const buckets = monthBuckets(args.today, count, args.tzOffsetMinutes);
    // Start early enough to catch readmissions at the start of the first month
    const from = new Date(Date.parse(buckets[0].start) - READMIT_DAYS * 86_400_000).toISOString();
    const [leaves, residents, location] = await Promise.all([
      ctx.db.query("resident_leaves")
        .withIndex("by_location_and_out", (q) => q.eq("locationId", locationId).gte("outAt", from).lt("outAt", buckets[buckets.length - 1].end))
        .take(MAX_RANGE),
      ctx.db.query("leads")
        .withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "moved_in"))
        .take(MAX_CENSUS),
      ctx.db.get("locations", locationId),
    ]);
    return {
      locationId,
      locationName: location?.name ?? "",
      census: residents.length,
      ...hospitalTrend(leaves, buckets, residents.length),
    };
  },
});

/** Current residents for the "send out" form, with who is already out. */
export const residentOptions = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const scope = await viewerLocation(ctx, args.locationId);
    if (!scope) return [];
    const [residents, out] = await Promise.all([
      ctx.db.query("leads")
        .withIndex("by_location_and_stage", (q) => q.eq("locationId", scope.locationId).eq("stage", "moved_in"))
        .take(MAX_CENSUS),
      currentlyOut(ctx, scope.locationId),
    ]);
    return residents
      .map((r) => ({
        _id: r._id,
        name: `${r.firstName} ${r.lastName}`.trim(),
        unitNumber: r.unitNumber,
        hospitalPreference: r.hospitalPreference,
        isOut: out.has(r._id),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

// ─── Mutations ───────────────────────────────────────────────────────────────

const detailFields = {
  kind: leaveKindValidator,
  reason: v.string(),
  destination: v.optional(v.string()),
  outAt: v.string(),
  expectedReturn: v.optional(v.string()),
};

export const create = mutation({
  args: { ...detailFields, locationId: v.optional(v.id("locations")), leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const { user, locationId } = await requireStaff(ctx, args.locationId);
    const problem = validateLeave(args, new Date().toISOString());
    if (problem) fail("BAD_REQUEST", problem);
    const lead = await ctx.db.get("leads", args.leadId);
    if (!lead || lead.locationId !== locationId) fail("BAD_REQUEST", "That resident isn't at this community");
    if (lead.stage !== "moved_in") fail("BAD_REQUEST", "Only current residents can be signed out");
    const already = await ctx.db.query("resident_leaves")
      .withIndex("by_lead_and_status", (q) => q.eq("leadId", lead._id).eq("status", "out"))
      .first();
    if (already) fail("CONFLICT", `${lead.firstName} is already marked out. Mark them back first.`);
    const residentName = `${lead.firstName} ${lead.lastName}`.trim();
    const id = await ctx.db.insert("resident_leaves", {
      locationId,
      leadId: lead._id,
      residentName,
      unitNumber: lead.unitNumber,
      kind: args.kind,
      reason: args.reason.trim(),
      destination: trimOrUndefined(args.destination),
      outAt: args.outAt,
      expectedReturn: args.expectedReturn || undefined,
      status: "out",
      loggedById: user._id,
      loggedByName: user.name ?? "Staff",
    });
    await logAction(ctx, {
      action: "create", resourceType: "resident_leave", resourceId: id, resourceLabel: label({ kind: args.kind, residentName }),
      description: `Marked ${residentName} out: ${LEAVE_LABELS[args.kind]}`, leadId: lead._id,
    });
    return id;
  },
});

export const update = mutation({
  args: { ...detailFields, leaveId: v.id("resident_leaves") },
  handler: async (ctx, args) => {
    const { row } = await requireLeave(ctx, args.leaveId);
    const problem = validateLeave(args, new Date().toISOString());
    if (problem) fail("BAD_REQUEST", problem);
    if (row.endedAt && row.endedAt < args.outAt) fail("BAD_REQUEST", "Departure is after they came back");
    const fields = {
      kind: args.kind,
      reason: args.reason.trim(),
      destination: trimOrUndefined(args.destination),
      outAt: args.outAt,
      expectedReturn: args.expectedReturn || undefined,
    };
    await ctx.db.patch("resident_leaves", row._id, fields);
    await logAction(ctx, {
      action: "update", resourceType: "resident_leave", resourceId: row._id, resourceLabel: label(row),
      before: { kind: row.kind, outAt: row.outAt, expectedReturn: row.expectedReturn ?? null },
      after: { kind: fields.kind, outAt: fields.outAt, expectedReturn: fields.expectedReturn ?? null },
      description: `Updated ${LEAVE_LABELS[row.kind].toLowerCase()} for ${row.residentName}`, leadId: row.leadId,
    });
    return null;
  },
});

/** Resident is back in the building. The return checklist opens. */
export const markReturned = mutation({
  args: { leaveId: v.id("resident_leaves"), returnedAt: v.string() },
  handler: async (ctx, args) => {
    const { row } = await requireLeave(ctx, args.leaveId);
    if (row.status !== "out") fail("CONFLICT", "This resident is already marked back");
    const problem = validateEnd(row.outAt, args.returnedAt, new Date().toISOString());
    if (problem) fail("BAD_REQUEST", problem);
    await ctx.db.patch("resident_leaves", row._id, { status: "returned", endedAt: args.returnedAt });
    await logAction(ctx, {
      action: "update", resourceType: "resident_leave", resourceId: row._id, resourceLabel: label(row),
      description: `${row.residentName} returned from ${LEAVE_LABELS[row.kind].toLowerCase()}`, leadId: row.leadId,
    });
    return null;
  },
});

/** The stay ended without a return (moved to skilled nursing, passed away, etc). */
export const closeWithoutReturn = mutation({
  args: { leaveId: v.id("resident_leaves"), endedAt: v.string(), outcomeNote: v.string() },
  handler: async (ctx, args) => {
    const { row } = await requireLeave(ctx, args.leaveId);
    if (row.status !== "out") fail("CONFLICT", "This stay is already closed");
    const problem = validateEnd(row.outAt, args.endedAt, new Date().toISOString());
    if (problem) fail("BAD_REQUEST", problem);
    if (!args.outcomeNote.trim()) fail("BAD_REQUEST", "Say what happened");
    await ctx.db.patch("resident_leaves", row._id, { status: "did_not_return", endedAt: args.endedAt, outcomeNote: args.outcomeNote.trim() });
    await logAction(ctx, {
      action: "update", resourceType: "resident_leave", resourceId: row._id, resourceLabel: label(row),
      description: `Closed ${LEAVE_LABELS[row.kind].toLowerCase()} for ${row.residentName} without return: ${args.outcomeNote.trim()}`,
      leadId: row.leadId,
    });
    return null;
  },
});

export const saveChecklist = mutation({
  args: {
    leaveId: v.id("resident_leaves"),
    reassessed: v.boolean(),
    medsReconciled: v.boolean(),
    familyNotifiedOnReturn: v.boolean(),
    returnNotes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { row, user } = await requireLeave(ctx, args.leaveId);
    if (!(await can(ctx, user, "hospital_return_checks", "edit"))) fail("FORBIDDEN", "Only nurses, med techs and administrators can complete the return checklist");
    if (row.status !== "returned") fail("BAD_REQUEST", "Mark the resident back first");
    const fields = {
      reassessed: args.reassessed,
      medsReconciled: args.medsReconciled,
      familyNotifiedOnReturn: args.familyNotifiedOnReturn,
      returnNotes: trimOrUndefined(args.returnNotes),
    };
    await ctx.db.patch("resident_leaves", row._id, fields);
    await logAction(ctx, {
      action: "update", resourceType: "resident_leave", resourceId: row._id, resourceLabel: label(row),
      before: { reassessed: row.reassessed ?? false, medsReconciled: row.medsReconciled ?? false, familyNotifiedOnReturn: row.familyNotifiedOnReturn ?? false },
      after: { reassessed: fields.reassessed, medsReconciled: fields.medsReconciled, familyNotifiedOnReturn: fields.familyNotifiedOnReturn },
      description: `Updated return checklist for ${row.residentName}`, leadId: row.leadId,
    });
    return null;
  },
});

export const remove = mutation({
  args: { leaveId: v.id("resident_leaves") },
  handler: async (ctx, args) => {
    const { row, user } = await requireLeave(ctx, args.leaveId);
    if (!(await can(ctx, user, "hospital_stays", "manage"))) fail("FORBIDDEN", "Only nurses and administrators can delete an entry");
    await ctx.db.delete("resident_leaves", row._id);
    await logAction(ctx, {
      action: "delete", resourceType: "resident_leave", resourceId: row._id, resourceLabel: label(row),
      before: { kind: row.kind, outAt: row.outAt, status: row.status },
      description: `Deleted ${LEAVE_LABELS[row.kind].toLowerCase()} entry for ${row.residentName}`, leadId: row.leadId,
    });
    return null;
  },
});
