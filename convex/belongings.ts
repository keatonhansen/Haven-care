import { v } from "convex/values";
import { opsMutation as mutation, opsQuery as query } from "./residentServer";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, getCurrentUser } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { can } from "./permissionGuard.ts";
import { fail, isDay } from "./maintenanceAccess.ts";
import {
  LIMITS, MAX_ITEMS, STATUS_LABELS, fingerprint, suggestedAckKind, summarize, validateAck, validateItem,
} from "./belongingsLogic.ts";

const MAX_ACKS = 25;

const categoryValidator = v.union(
  v.literal("clothing"), v.literal("jewelry"), v.literal("electronics"), v.literal("furniture"),
  v.literal("mobility"), v.literal("medical"), v.literal("documents"), v.literal("keepsakes"), v.literal("other"),
);
const statusValidator = v.union(
  v.literal("in_room"), v.literal("returned"), v.literal("donated"), v.literal("discarded"), v.literal("missing"),
);
const kindValidator = v.union(v.literal("move_in"), v.literal("update"), v.literal("move_out"));

const staffName = (u: Doc<"users">) => u.name ?? u.email ?? "Staff";
const residentName = (l: Doc<"leads">) => `${l.firstName} ${l.lastName}`.trim();
const trimmed = (s: string | undefined) => (s?.trim() ? s.trim() : undefined);

/** Signed-in staff with a role, who can see this resident's community. Null when not allowed. */
async function residentScope(ctx: QueryCtx | MutationCtx, leadId: Id<"leads">) {
  const user = await getCurrentUser(ctx);
  if (!user?.role) return null;
  const lead = await ctx.db.get("leads", leadId);
  if (!lead?.locationId || !canAccessLocation(user, lead.locationId)) return null;
  return { user, lead, locationId: lead.locationId };
}

async function requireResident(ctx: MutationCtx, leadId: Id<"leads">) {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Please sign in");
  if (!user.role) return fail("FORBIDDEN", "Your account doesn't have a staff role yet");
  const scope = await residentScope(ctx, leadId);
  if (!scope) return fail("FORBIDDEN", "You don't have access to this resident");
  return scope;
}

async function requireItem(ctx: MutationCtx, id: Id<"resident_belongings">) {
  const item = await ctx.db.get("resident_belongings", id);
  if (!item) return fail("NOT_FOUND", "Item not found");
  return { item, ...(await requireResident(ctx, item.leadId)) };
}

const itemsOf = (ctx: QueryCtx, leadId: Id<"leads">) =>
  ctx.db.query("resident_belongings").withIndex("by_lead", (q) => q.eq("leadId", leadId)).take(MAX_ITEMS);

const latestAck = (ctx: QueryCtx, leadId: Id<"leads">) =>
  ctx.db.query("belongings_acks").withIndex("by_lead_and_signedAt", (q) => q.eq("leadId", leadId)).order("desc").first();

// ─── Queries ─────────────────────────────────────────────────────────────────

/** Everything the Belongings tab and its printout need for one resident. */
export const forResident = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, { leadId }) => {
    const scope = await residentScope(ctx, leadId);
    if (!scope) return null;
    const { lead, user } = scope;
    const [rows, acks, location] = await Promise.all([
      itemsOf(ctx, leadId),
      ctx.db.query("belongings_acks").withIndex("by_lead_and_signedAt", (q) => q.eq("leadId", leadId)).order("desc").take(MAX_ACKS),
      ctx.db.get("locations", scope.locationId),
    ]);
    const latest = acks[0] ?? null;
    // Managers can remove entries that a family has already signed off on
    const isManager = await can(ctx, user, "belongings", "manage");
    const items = await Promise.all(
      rows
        .sort((a, b) => a.category.localeCompare(b.category) || a.item.localeCompare(b.item))
        .map(async (i) => ({
          ...i,
          photoUrl: i.photoStorageId ? await ctx.storage.getUrl(i.photoStorageId) : null,
          // Anyone can fix an entry nobody has signed off on yet
          canRemove: isManager || !latest || i._creationTime > latest._creationTime,
        })),
    );
    return {
      resident: {
        name: residentName(lead),
        unitNumber: lead.unitNumber ?? null,
        stage: lead.stage,
        moveInDate: lead.moveInDate ?? null,
        poaName: lead.poaName ?? null,
        poaRelationship: lead.poaRelationship ?? null,
        locationName: location?.name ?? "",
      },
      items,
      summary: summarize(rows),
      full: rows.length >= MAX_ITEMS,
      acks: await Promise.all(acks.map(async (a) => ({
        ...a,
        signatureUrl: a.signatureStorageId ? await ctx.storage.getUrl(a.signatureStorageId) : null,
      }))),
      changedSinceAck: latest ? latest.fingerprint !== fingerprint(rows) : rows.length > 0,
      suggestedKind: suggestedAckKind(lead.stage, latest !== null),
    };
  },
});

/** Small status for the Move-Out tab: how much of the list has been reviewed. */
export const moveOutStatus = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, { leadId }) => {
    const scope = await residentScope(ctx, leadId);
    if (!scope) return null;
    const [rows, latest] = await Promise.all([itemsOf(ctx, leadId), latestAck(ctx, leadId)]);
    return {
      summary: summarize(rows),
      moveOutAck: latest?.kind === "move_out" && latest.fingerprint === fingerprint(rows)
        ? { signerName: latest.signerName, signedAt: latest.signedAt }
        : null,
    };
  },
});

// ─── Mutations ───────────────────────────────────────────────────────────────

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return fail("UNAUTHENTICATED", "Please sign in");
    if (!user.role) return fail("FORBIDDEN", "Your account doesn't have a staff role yet");
    return await ctx.storage.generateUploadUrl();
  },
});

const itemFields = {
  item: v.string(),
  description: v.optional(v.string()),
  category: categoryValidator,
  quantity: v.number(),
  valueCents: v.optional(v.number()),
};

export const add = mutation({
  args: { leadId: v.id("leads"), ...itemFields, addedOn: v.string(), photoStorageId: v.optional(v.id("_storage")) },
  handler: async (ctx, args) => {
    const { user, lead, locationId } = await requireResident(ctx, args.leadId);
    const problem = validateItem(args);
    if (problem) fail("BAD_REQUEST", problem);
    if (!isDay(args.addedOn)) fail("BAD_REQUEST", "Pick the date the item was added");
    if ((await itemsOf(ctx, args.leadId)).length >= MAX_ITEMS) fail("BAD_REQUEST", `An inventory holds up to ${MAX_ITEMS} entries. Group similar items together.`);
    const item = args.item.trim();
    const id = await ctx.db.insert("resident_belongings", {
      locationId, leadId: args.leadId, item, description: trimmed(args.description), category: args.category,
      quantity: args.quantity, valueCents: args.valueCents, photoStorageId: args.photoStorageId,
      addedOn: args.addedOn, status: "in_room", addedById: user._id, addedByName: staffName(user),
    });
    await logAction(ctx, {
      action: "create", resourceType: "resident_belonging", resourceId: id, resourceLabel: item,
      description: `Added ${args.quantity > 1 ? `${args.quantity} × ` : ""}${item} to ${residentName(lead)}'s belongings`, leadId: lead._id,
    });
    return id;
  },
});

export const update = mutation({
  args: {
    id: v.id("resident_belongings"),
    ...itemFields,
    // undefined keeps the photo, null removes it, an id replaces it
    photoStorageId: v.optional(v.union(v.id("_storage"), v.null())),
  },
  handler: async (ctx, args) => {
    const { item: row, user, lead } = await requireItem(ctx, args.id);
    const problem = validateItem(args);
    if (problem) fail("BAD_REQUEST", problem);
    const patch: Partial<Doc<"resident_belongings">> = {
      item: args.item.trim(), description: trimmed(args.description), category: args.category,
      quantity: args.quantity, valueCents: args.valueCents, updatedByName: staffName(user),
    };
    if (args.photoStorageId !== undefined) {
      if (row.photoStorageId && row.photoStorageId !== args.photoStorageId) await ctx.storage.delete(row.photoStorageId);
      patch.photoStorageId = args.photoStorageId ?? undefined;
    }
    await ctx.db.patch("resident_belongings", row._id, patch);
    await logAction(ctx, {
      action: "update", resourceType: "resident_belonging", resourceId: row._id, resourceLabel: patch.item,
      before: { item: row.item, quantity: row.quantity, valueCents: row.valueCents },
      after: { item: patch.item, quantity: patch.quantity, valueCents: patch.valueCents },
      description: `Updated ${patch.item} in ${residentName(lead)}'s belongings`, leadId: lead._id,
    });
    return null;
  },
});

/** Move-out review: record what happened to an item (or put it back to "in room"). */
export const setStatus = mutation({
  args: { id: v.id("resident_belongings"), status: statusValidator, note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { item: row, user, lead } = await requireItem(ctx, args.id);
    const note = trimmed(args.note);
    if ((note?.length ?? 0) > LIMITS.note) fail("BAD_REQUEST", `Keep the note under ${LIMITS.note} characters`);
    const reviewed = args.status !== "in_room";
    await ctx.db.patch("resident_belongings", row._id, {
      status: args.status,
      statusNote: reviewed ? note : undefined,
      reviewedAt: reviewed ? new Date().toISOString() : undefined,
      reviewedByName: reviewed ? staffName(user) : undefined,
    });
    await logAction(ctx, {
      action: "update", resourceType: "resident_belonging", resourceId: row._id, resourceLabel: row.item,
      before: { status: row.status }, after: { status: args.status },
      description: `Marked ${row.item} as ${STATUS_LABELS[args.status].toLowerCase()} for ${residentName(lead)}${note ? ` (${note})` : ""}`,
      leadId: lead._id,
    });
    return null;
  },
});

export const remove = mutation({
  args: { id: v.id("resident_belongings") },
  handler: async (ctx, args) => {
    const { item: row, user, lead } = await requireItem(ctx, args.id);
    const latest = await latestAck(ctx, row.leadId);
    const signedOff = latest !== null && row._creationTime <= latest._creationTime;
    if (signedOff && !(await can(ctx, user, "belongings", "manage"))) {
      fail("FORBIDDEN", "This item is on a signed list. Ask the front desk or an administrator to remove it, or mark what happened to it instead.");
    }
    if (row.photoStorageId) await ctx.storage.delete(row.photoStorageId);
    await ctx.db.delete("resident_belongings", row._id);
    await logAction(ctx, {
      action: "delete", resourceType: "resident_belonging", resourceId: row._id, resourceLabel: row.item,
      before: { item: row.item, quantity: row.quantity, valueCents: row.valueCents, status: row.status },
      description: `Removed ${row.item} from ${residentName(lead)}'s belongings`, leadId: lead._id,
    });
    return null;
  },
});

/** The resident or family member confirms the list as it stands right now. */
export const acknowledge = mutation({
  args: {
    leadId: v.id("leads"),
    kind: kindValidator,
    signerName: v.string(),
    relationship: v.string(),
    signatureStorageId: v.optional(v.id("_storage")),
  },
  handler: async (ctx, args) => {
    const { user, lead, locationId } = await requireResident(ctx, args.leadId);
    const problem = validateAck(args);
    if (problem) fail("BAD_REQUEST", problem);
    const rows = await itemsOf(ctx, args.leadId);
    if (rows.length === 0) fail("BAD_REQUEST", "Add the resident's belongings before asking for a sign-off");
    const summary = summarize(rows);
    if (args.kind === "move_out" && summary.inRoom > 0) {
      fail("BAD_REQUEST", `Mark what happened to the ${summary.inRoom} item${summary.inRoom === 1 ? "" : "s"} still in the room first`);
    }
    const signerName = args.signerName.trim();
    const id = await ctx.db.insert("belongings_acks", {
      locationId, leadId: args.leadId, kind: args.kind, signerName, relationship: args.relationship.trim(),
      signatureStorageId: args.signatureStorageId, signedAt: new Date().toISOString(),
      witnessedById: user._id, witnessedByName: staffName(user),
      itemCount: summary.entries, valueCents: summary.valueCents, fingerprint: fingerprint(rows),
    });
    await logAction(ctx, {
      action: "create", resourceType: "belongings_ack", resourceId: id, resourceLabel: signerName,
      description: `${signerName} acknowledged ${residentName(lead)}'s belongings list (${summary.entries} entries)`, leadId: lead._id,
    });
    return id;
  },
});
