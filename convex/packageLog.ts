import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { opsMutation as mutation, opsQuery as query } from "./residentServer";
import type { MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { logAction } from "./auditLog.ts";
import { fail } from "./maintenanceAccess.ts";
import { requireScope, staffScope } from "./frontDeskAccess.ts";
import { can } from "./permissionGuard.ts";
import { isFeatureOn, requireFeature } from "./featureGuard.ts";
import {
  CARRIER_LABELS, KIND_LABELS, LIMITS, MAX_WAITING, familyNoteText, validateHandoff, validateReceive,
} from "./packageLogLogic.ts";

const MAX_HANDOFF = 50;
const FEATURE = "packages";

const kindValidator = v.union(v.literal("package"), v.literal("mail"), v.literal("perishable"), v.literal("other"));
const carrierValidator = v.union(
  v.literal("usps"), v.literal("ups"), v.literal("fedex"), v.literal("amazon"),
  v.literal("dhl"), v.literal("courier"), v.literal("other"),
);

const trimmed = (s: string | undefined) => (s?.trim() ? s.trim() : undefined);
const label = (row: Pick<Doc<"package_logs">, "kind" | "carrier" | "residentName">) =>
  `${KIND_LABELS[row.kind]} (${CARRIER_LABELS[row.carrier]}) for ${row.residentName}`;

// ─── Queries ─────────────────────────────────────────────────────────────────

/** Everything still waiting at the desk, oldest first. */
export const waiting = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const scope = await staffScope(ctx, args.locationId);
    if (!scope) return null;
    if (!(await isFeatureOn(ctx, scope.locationId, FEATURE))) return null;
    const [items, location] = await Promise.all([
      ctx.db.query("package_logs")
        .withIndex("by_location_and_status_and_receivedAt", (q) => q.eq("locationId", scope.locationId).eq("status", "waiting"))
        .take(MAX_WAITING),
      ctx.db.get("locations", scope.locationId),
    ]);
    return {
      locationId: scope.locationId,
      locationName: location?.name ?? "",
      items,
      canDelete: await can(ctx, scope.user, "front_desk_logs", "manage"),
    };
  },
});

/** Past items: everything received on one day, or everything for one resident. */
export const history = query({
  args: {
    locationId: v.optional(v.id("locations")),
    filter: v.union(
      v.object({ kind: v.literal("day"), startIso: v.string(), endIso: v.string() }),
      v.object({ kind: v.literal("resident"), leadId: v.id("leads") }),
    ),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const empty = { page: [], isDone: true, continueCursor: "" };
    const scope = await staffScope(ctx, args.locationId);
    if (!scope) return empty;
    const { locationId } = scope;
    if (!(await isFeatureOn(ctx, locationId, FEATURE))) return empty;
    const f = args.filter;
    if (f.kind === "day") {
      return await ctx.db.query("package_logs")
        .withIndex("by_location_and_receivedAt", (q) => q.eq("locationId", locationId).gte("receivedAt", f.startIso).lt("receivedAt", f.endIso))
        .order("desc")
        .paginate(args.paginationOpts);
    }
    const lead = await ctx.db.get("leads", f.leadId);
    if (!lead || lead.locationId !== locationId) return empty;
    return await ctx.db.query("package_logs")
      .withIndex("by_lead_and_receivedAt", (q) => q.eq("leadId", f.leadId))
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

// ─── Mutations ───────────────────────────────────────────────────────────────

export const receive = mutation({
  args: {
    locationId: v.optional(v.id("locations")),
    leadId: v.id("leads"),
    kind: kindValidator,
    carrier: carrierValidator,
    description: v.optional(v.string()),
    trackingNumber: v.optional(v.string()),
    pieces: v.number(),
    storedAt: v.optional(v.string()),
    notifyFamily: v.boolean(),
  },
  handler: async (ctx, args) => {
    const { user, locationId } = await requireScope(ctx, args.locationId);
    await requireFeature(ctx, locationId, FEATURE);
    const problem = validateReceive(args);
    if (problem) fail("BAD_REQUEST", problem);
    const lead = await ctx.db.get("leads", args.leadId);
    if (!lead || lead.locationId !== locationId || lead.stage !== "moved_in") {
      fail("BAD_REQUEST", "That resident isn't living at this community");
    }
    const resident = lead!;
    const waitingCount = await ctx.db.query("package_logs")
      .withIndex("by_location_and_status_and_receivedAt", (q) => q.eq("locationId", locationId).eq("status", "waiting"))
      .take(MAX_WAITING);
    if (waitingCount.length >= MAX_WAITING) fail("BAD_REQUEST", "The waiting list is full. Hand off delivered items first.");

    const staffName = user.name ?? user.email ?? "Staff";
    const description = trimmed(args.description);
    const familyUpdateId = args.notifyFamily
      ? await ctx.db.insert("family_updates", {
        leadId: resident._id,
        content: familyNoteText({
          kind: args.kind, carrier: args.carrier, pieces: args.pieces,
          firstName: resident.preferredName || resident.firstName, description,
        }),
        category: "general",
        visibleToFamily: true,
        postedBy: user._id,
        posterName: staffName,
      })
      : undefined;

    const id = await ctx.db.insert("package_logs", {
      locationId,
      leadId: resident._id,
      residentName: `${resident.firstName} ${resident.lastName}`.trim(),
      unitNumber: resident.unitNumber ?? undefined,
      kind: args.kind,
      carrier: args.carrier,
      description,
      trackingNumber: trimmed(args.trackingNumber),
      pieces: args.pieces,
      storedAt: trimmed(args.storedAt),
      status: "waiting",
      receivedAt: new Date().toISOString(),
      receivedById: user._id,
      receivedByName: staffName,
      familyUpdateId,
    });
    const row = (await ctx.db.get("package_logs", id))!;
    await logAction(ctx, {
      action: "create", resourceType: "package_log", resourceId: id, resourceLabel: label(row),
      description: `Received ${label(row)}${args.pieces > 1 ? ` (${args.pieces} pieces)` : ""}${familyUpdateId ? ", family notified" : ""}`,
      leadId: resident._id,
    });
    return id;
  },
});

/** Loads the given items and checks they're all waiting at one community the user can work in. */
async function loadWaiting(ctx: MutationCtx, ids: Id<"package_logs">[]) {
  if (ids.length === 0) return fail("BAD_REQUEST", "Pick at least one item");
  if (ids.length > MAX_HANDOFF) return fail("BAD_REQUEST", `Hand off at most ${MAX_HANDOFF} items at a time`);
  const rows = await Promise.all(ids.map((id) => ctx.db.get("package_logs", id)));
  if (rows.some((r) => !r)) return fail("NOT_FOUND", "One of those items no longer exists");
  const found = rows.filter((r): r is Doc<"package_logs"> => r !== null);
  const locationId = found[0].locationId;
  if (found.some((r) => r.locationId !== locationId)) fail("BAD_REQUEST", "Those items are at different communities");
  const scope = await requireScope(ctx, locationId);
  await requireFeature(ctx, locationId, FEATURE);
  // Already handed off on another device: skip those quietly.
  return { ...scope, rows: found.filter((r) => r.status === "waiting") };
}

export const deliver = mutation({
  args: { ids: v.array(v.id("package_logs")), handedTo: v.string(), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const problem = validateHandoff(args);
    if (problem) fail("BAD_REQUEST", problem);
    const { user, rows } = await loadWaiting(ctx, args.ids);
    const now = new Date().toISOString();
    const by = user.name ?? user.email ?? "Staff";
    for (const row of rows) {
      await ctx.db.patch("package_logs", row._id, {
        status: "delivered", handedTo: args.handedTo.trim(), closedAt: now, closedByName: by, closeNote: trimmed(args.note),
      });
      await logAction(ctx, {
        action: "update", resourceType: "package_log", resourceId: row._id, resourceLabel: label(row),
        description: `Handed off ${label(row)} to ${args.handedTo.trim()}`, leadId: row.leadId,
      });
    }
    return rows.length;
  },
});

/** Sent back to the sender (refused, wrong resident, moved out). */
export const markReturned = mutation({
  args: { id: v.id("package_logs"), note: v.string() },
  handler: async (ctx, args) => {
    const note = args.note.trim();
    if (!note) fail("BAD_REQUEST", "Say why it was sent back");
    if (note.length > LIMITS.note) fail("BAD_REQUEST", `Keep the note under ${LIMITS.note} characters`);
    const { user, rows } = await loadWaiting(ctx, [args.id]);
    const row = rows[0];
    if (!row) return null;
    await ctx.db.patch("package_logs", row._id, {
      status: "returned", closedAt: new Date().toISOString(), closedByName: user.name ?? user.email ?? "Staff", closeNote: note,
    });
    await logAction(ctx, {
      action: "update", resourceType: "package_log", resourceId: row._id, resourceLabel: label(row),
      description: `Returned ${label(row)} to sender: ${note}`, leadId: row.leadId,
    });
    return null;
  },
});

/** Puts a handed-off item back on the waiting list, for a hand-off recorded by mistake. */
export const reopen = mutation({
  args: { id: v.id("package_logs") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get("package_logs", args.id);
    if (!row) return fail("NOT_FOUND", "Item not found");
    await requireScope(ctx, row.locationId);
    await requireFeature(ctx, row.locationId, FEATURE);
    if (row.status === "waiting") return null;
    await ctx.db.patch("package_logs", row._id, {
      status: "waiting", handedTo: undefined, closedAt: undefined, closedByName: undefined, closeNote: undefined,
    });
    await logAction(ctx, {
      action: "update", resourceType: "package_log", resourceId: row._id, resourceLabel: label(row),
      description: `Moved ${label(row)} back to waiting (was ${row.status})`, leadId: row.leadId,
    });
    return null;
  },
});

export const remove = mutation({
  args: { id: v.id("package_logs") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get("package_logs", args.id);
    if (!row) return fail("NOT_FOUND", "Item not found");
    const { user } = await requireScope(ctx, row.locationId);
    await requireFeature(ctx, row.locationId, FEATURE);
    if (!(await can(ctx, user, "front_desk_logs", "manage"))) fail("FORBIDDEN", "Only the front desk and administrators can delete entries");
    await ctx.db.delete("package_logs", row._id);
    await logAction(ctx, {
      action: "delete", resourceType: "package_log", resourceId: row._id, resourceLabel: label(row),
      before: { residentName: row.residentName, kind: row.kind, carrier: row.carrier, receivedAt: row.receivedAt, status: row.status },
      description: `Deleted ${label(row)}`, leadId: row.leadId,
    });
    return null;
  },
});
