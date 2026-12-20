import { mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, getCurrentUser, resolveLocation } from "./locationScope.ts";
import { can } from "./permissionGuard.ts";
import { fail } from "./maintenanceAccess.ts";
import { logAction } from "./auditLog.ts";
import { MAX_ENTRIES, checkEntry, sectionValidator, type CallSection } from "./callListLogic.ts";

const clip = (s: string | undefined, max = 120) => (s?.trim() ? s.trim().slice(0, max) : undefined);
const MANAGE_MESSAGE = "Only administrators can change the call list";

const entryFields = {
  section: sectionValidator,
  name: v.string(),
  role: v.optional(v.string()),
  phone: v.string(),
  altPhone: v.optional(v.string()),
  notes: v.optional(v.string()),
  userId: v.optional(v.id("users")),
};

async function manager(ctx: MutationCtx, locationId: Id<"locations"> | undefined) {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Please sign in");
  if (!(await can(ctx, user, "leadership", "manage"))) return fail("FORBIDDEN", MANAGE_MESSAGE);
  const loc = await resolveLocation(ctx, user, locationId);
  if (!loc) return fail("FORBIDDEN", "Pick a community you have access to");
  return { user, locationId: loc };
}

async function sectionRows(ctx: MutationCtx, locationId: Id<"locations">, section: CallSection) {
  return await ctx.db.query("call_list_entries")
    .withIndex("by_location_and_section_and_order", (q) => q.eq("locationId", locationId).eq("section", section))
    .take(MAX_ENTRIES);
}

/** The call list for a community. Every staff member can see it; it's useless if hidden. */
export const list = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId || !(await can(ctx, user, "leadership", "view"))) return null;
    const [rows, location, canManage] = await Promise.all([
      ctx.db.query("call_list_entries").withIndex("by_location_and_section_and_order", (q) => q.eq("locationId", locationId)).take(MAX_ENTRIES * 2),
      ctx.db.get("locations", locationId),
      can(ctx, user, "leadership", "manage"),
    ]);
    const staff = canManage
      ? (await ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(300))
          .filter((u) => u.isActive !== false && !!u.name)
          .map((u) => ({ _id: u._id, name: u.name!, title: u.title ?? null, phone: u.phone ?? null }))
          .sort((a, b) => a.name.localeCompare(b.name))
      : [];
    const updated = rows.reduce<{ at: string; by: string } | null>((m, r) => (!m || r.updatedAt > m.at ? { at: r.updatedAt, by: r.updatedByName } : m), null);
    return {
      locationId, locationName: location?.name ?? "", locationPhone: location?.phone ?? null, address: location?.address ?? null,
      canManage, staff, lastUpdated: updated,
      entries: rows.map((r) => ({
        _id: r._id, section: r.section, order: r.order, name: r.name, role: r.role ?? null, phone: r.phone,
        altPhone: r.altPhone ?? null, notes: r.notes ?? null, userId: r.userId ?? null,
      })),
    };
  },
});

export const add = mutation({
  args: { locationId: v.optional(v.id("locations")), ...entryFields },
  handler: async (ctx, args) => {
    const { user, locationId } = await manager(ctx, args.locationId);
    const problem = checkEntry(args);
    if (problem) fail("BAD_REQUEST", problem);
    if (args.userId) {
      const linked = await ctx.db.get("users", args.userId);
      if (!linked || linked.locationId !== locationId) fail("BAD_REQUEST", "That staff member isn't at this community");
    }
    const rows = await sectionRows(ctx, locationId, args.section);
    if (rows.length >= MAX_ENTRIES) fail("BAD_REQUEST", `A section holds up to ${MAX_ENTRIES} entries`);
    const id = await ctx.db.insert("call_list_entries", {
      locationId, section: args.section, order: (rows[rows.length - 1]?.order ?? 0) + 1,
      name: clip(args.name)!, role: clip(args.role), phone: clip(args.phone, 40)!, altPhone: clip(args.altPhone, 40),
      notes: clip(args.notes, 300), userId: args.userId, updatedAt: new Date().toISOString(), updatedByName: user.name ?? "Administrator",
    });
    await logAction(ctx, { action: "create", resourceType: "call_list", resourceId: id, resourceLabel: args.name, description: `Added ${args.name} to the emergency call list` });
    return id;
  },
});

async function editable(ctx: MutationCtx, id: Id<"call_list_entries">) {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Please sign in");
  const row = await ctx.db.get("call_list_entries", id);
  if (!row || !canAccessLocation(user, row.locationId)) return fail("NOT_FOUND", "Entry not found");
  if (!(await can(ctx, user, "leadership", "manage"))) return fail("FORBIDDEN", MANAGE_MESSAGE);
  return { user, row };
}

export const update = mutation({
  args: { id: v.id("call_list_entries"), ...entryFields },
  handler: async (ctx, args) => {
    const { user, row } = await editable(ctx, args.id);
    if (args.section !== row.section) fail("BAD_REQUEST", "Remove and re-add to move between sections");
    const problem = checkEntry(args);
    if (problem) fail("BAD_REQUEST", problem);
    await ctx.db.patch("call_list_entries", row._id, {
      name: clip(args.name)!, role: clip(args.role), phone: clip(args.phone, 40)!, altPhone: clip(args.altPhone, 40),
      notes: clip(args.notes, 300), updatedAt: new Date().toISOString(), updatedByName: user.name ?? "Administrator",
    });
    return null;
  },
});

export const remove = mutation({
  args: { id: v.id("call_list_entries") },
  handler: async (ctx, args) => {
    const { row } = await editable(ctx, args.id);
    await ctx.db.delete("call_list_entries", row._id);
    await logAction(ctx, { action: "delete", resourceType: "call_list", resourceId: row._id, resourceLabel: row.name, description: `Removed ${row.name} from the emergency call list` });
    return null;
  },
});

/** Swaps an entry with its neighbor above or below. */
export const move = mutation({
  args: { id: v.id("call_list_entries"), direction: v.union(v.literal("up"), v.literal("down")) },
  handler: async (ctx, args) => {
    const { row } = await editable(ctx, args.id);
    const rows = await sectionRows(ctx, row.locationId, row.section);
    const i = rows.findIndex((r) => r._id === row._id);
    const j = args.direction === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= rows.length) return null;
    await ctx.db.patch("call_list_entries", rows[i]._id, { order: rows[j].order });
    await ctx.db.patch("call_list_entries", rows[j]._id, { order: rows[i].order });
    return null;
  },
});
