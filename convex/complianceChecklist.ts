import { ConvexError, v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { internalMutation, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, resolveLocation } from "./locationScope";
import { logAction } from "./auditLog";
import { can } from "./permissionGuard.ts";
import { complianceCadenceValidator, complianceLinkValidator } from "./complianceChecklistValidators";
import {
  DEFAULT_ITEMS, fireDrillShiftsMissing, itemStatus, periodFor, previousPeriod, validateItem, validateSignOff,
  type ItemStatus, type LinkKey, type Period,
} from "./complianceChecklistLogic";

/** Leadership can change the checklist itself; all staff can sign items off. */

function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

function checkDay(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) fail("BAD_REQUEST", "Invalid date");
}

async function requireStaff(ctx: QueryCtx | MutationCtx, requested?: Id<"locations">) {
  const user = await getCurrentUser(ctx);
  if (!user) fail("UNAUTHENTICATED", "Please sign in");
  if (!user.role) fail("FORBIDDEN", "Your account doesn't have a staff role yet");
  const locationId = await resolveLocation(ctx, user, requested);
  if (!locationId) fail("BAD_REQUEST", "Choose a community");
  return { user, locationId };
}

async function requireItem(ctx: MutationCtx, itemId: Id<"compliance_items">) {
  const item = await ctx.db.get("compliance_items", itemId);
  if (!item) fail("NOT_FOUND", "Checklist item not found");
  const { user } = await requireStaff(ctx, item.locationId);
  return { item, user };
}

// ─── Evidence from logs kept elsewhere in the app ────────────────────────────

type Evidence = { ok: boolean; summary: string };

/** UTC instants bounding a period of community-local calendar days. */
function periodBounds(period: Period, tzOffsetMinutes: number) {
  const toUtc = (day: string, addDays: number) => {
    const [y, m, d] = day.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + addDays) + tzOffsetMinutes * 60_000).toISOString();
  };
  return { startIso: toUtc(period.start, 0), endIso: toUtc(period.end, 1) };
}

async function evidenceFor(
  ctx: QueryCtx, locationId: Id<"locations">, key: LinkKey, period: Period, tzOffsetMinutes: number,
): Promise<Evidence> {
  const { startIso, endIso } = periodBounds(period, tzOffsetMinutes);
  switch (key) {
    case "fridge": {
      const rows = await ctx.db.query("fridge_temps")
        .withIndex("by_location_and_reading", (q) => q.eq("locationId", locationId).gte("readingAt", startIso).lt("readingAt", endIso))
        .take(100);
      const out = rows.filter((r) => !r.inRange).length;
      if (rows.length === 0) return { ok: false, summary: "No fridge reading logged yet" };
      return { ok: out === 0, summary: out ? `${out} reading(s) out of range` : `${rows.length} reading(s), all in range` };
    }
    case "water": {
      const rows = await ctx.db.query("water_temps")
        .withIndex("by_location_and_reading", (q) => q.eq("locationId", locationId).gte("readingAt", startIso).lt("readingAt", endIso))
        .take(200);
      const out = rows.filter((r) => !r.inRange).length;
      if (rows.length === 0) return { ok: false, summary: "No water temperatures logged yet" };
      return { ok: out === 0, summary: out ? `${out} fixture(s) out of range` : `${rows.length} fixture(s) checked, all safe` };
    }
    case "controlled": {
      const rows = (await ctx.db.query("controlled_counts")
        .withIndex("by_counted_at", (q) => q.gte("countedAt", startIso).lt("countedAt", endIso))
        .take(500)).filter((r) => r.locationId === locationId);
      const open = rows.filter((r) => r.status === "discrepancy").length;
      if (rows.length === 0) return { ok: false, summary: "No counts logged yet" };
      return { ok: open === 0, summary: open ? `${open} unresolved discrepancy` : `${rows.length} count(s), no discrepancies` };
    }
    case "fire_drill":
    case "disaster_drill": {
      const type = key === "fire_drill" ? "fire" : "disaster";
      const year = Number(period.start.slice(0, 4));
      const drills = (await ctx.db.query("fire_drills")
        .withIndex("by_type_and_year", (q) => q.eq("drillType", type).eq("year", year))
        .take(200))
        .filter((d) => d.locationId === locationId && d.drillDate.slice(0, 10) >= period.start && d.drillDate.slice(0, 10) <= period.end);
      if (type === "disaster") {
        return drills.length ? { ok: true, summary: `Held ${drills[0].drillDate.slice(0, 10)}` } : { ok: false, summary: "No disaster drill logged" };
      }
      const missing = fireDrillShiftsMissing(drills.map((d) => d.shift));
      if (drills.length === 0) return { ok: false, summary: "No fire drills logged this quarter" };
      return { ok: missing.length === 0, summary: missing.length ? `Still needed: ${missing.join(", ")} shift` : "All three shifts drilled" };
    }
    case "qa_meeting": {
      const quarter = `${period.start.slice(0, 4)}-Q${period.key.slice(-1)}`;
      const meeting = await ctx.db.query("qa_meetings")
        .withIndex("by_location_and_quarter", (q) => q.eq("locationId", locationId).eq("quarter", quarter))
        .first();
      return meeting ? { ok: true, summary: `Met ${meeting.meetingDate}` } : { ok: false, summary: "No committee meeting logged" };
    }
  }
}

// ─── Queries ─────────────────────────────────────────────────────────────────

type SignoffView = Pick<Doc<"compliance_signoffs">, "_id" | "status" | "notes" | "completedAt" | "completedByName" | "completedById">;

const signoffView = (s: Doc<"compliance_signoffs"> | null): SignoffView | null =>
  s && { _id: s._id, status: s.status, notes: s.notes, completedAt: s.completedAt, completedByName: s.completedByName, completedById: s.completedById };

/** Every checklist item with this period's status, last period's status and any linked evidence. */
export const list = query({
  args: {
    locationId: v.optional(v.id("locations")),
    today: v.string(),
    tzOffsetMinutes: v.number(),
    includeInactive: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    checkDay(args.today);
    const user = await getCurrentUser(ctx);
    if (!user?.role) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    const canManage = await can(ctx, user, "compliance", "manage");
    if (!locationId) return { locationId: null, canManage, items: [] };
    const tz = Math.max(-840, Math.min(840, args.tzOffsetMinutes));

    const all = await ctx.db.query("compliance_items").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(200);
    const items = all.filter((i) => args.includeInactive || i.isActive).sort((a, b) => a.sortOrder - b.sortOrder);

    const rows = await Promise.all(items.map(async (item) => {
      const current = periodFor(item.cadence, args.today);
      const previous = previousPeriod(item.cadence, args.today);
      const [now, before] = await Promise.all([current, previous].map((p) =>
        ctx.db.query("compliance_signoffs").withIndex("by_item_and_period", (q) => q.eq("itemId", item._id).eq("periodKey", p.key)).first(),
      ));
      // Only flag last period once the item existed for all of it
      const existedLastPeriod = new Date(item._creationTime).toISOString().slice(0, 10) <= previous.start;
      const evidence = item.isActive && item.linkKey ? await evidenceFor(ctx, locationId, item.linkKey, current, tz) : null;
      const status: ItemStatus = itemStatus(current, args.today, now?.status ?? null);
      return {
        item,
        period: current,
        status,
        signoff: signoffView(now),
        previous: { period: previous, missed: existedLastPeriod && !before, signoff: signoffView(before) },
        evidence,
      };
    }));
    return { locationId, canManage, items: rows };
  },
});

/** Sign-off history for a community, newest first. */
export const history = query({
  args: { locationId: v.optional(v.id("locations")), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const { locationId } = await requireStaff(ctx, args.locationId);
    const page = await ctx.db.query("compliance_signoffs")
      .withIndex("by_location_and_completed", (q) => q.eq("locationId", locationId))
      .order("desc")
      .paginate(args.paginationOpts);
    const titles = new Map<Id<"compliance_items">, Doc<"compliance_items"> | null>();
    for (const s of page.page) {
      if (!titles.has(s.itemId)) titles.set(s.itemId, await ctx.db.get("compliance_items", s.itemId));
    }
    return {
      ...page,
      page: page.page.map((s) => {
        const item = titles.get(s.itemId);
        return { ...s, title: item?.title ?? "Removed item", ruleRef: item?.ruleRef ?? "", cadence: item?.cadence ?? null };
      }),
    };
  },
});

// ─── Sign-offs ───────────────────────────────────────────────────────────────

/** Mark this period (or a missed last period) complete or as an exception. */
export const signOff = mutation({
  args: {
    itemId: v.id("compliance_items"),
    today: v.string(),
    which: v.union(v.literal("current"), v.literal("previous")),
    status: v.union(v.literal("complete"), v.literal("exception")),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    checkDay(args.today);
    const { item, user } = await requireItem(ctx, args.itemId);
    if (!item.isActive) fail("BAD_REQUEST", "This item is turned off");
    const problem = validateSignOff(args.status, args.notes);
    if (problem) fail("BAD_REQUEST", problem);
    const period = args.which === "current" ? periodFor(item.cadence, args.today) : previousPeriod(item.cadence, args.today);
    const existing = await ctx.db.query("compliance_signoffs")
      .withIndex("by_item_and_period", (q) => q.eq("itemId", item._id).eq("periodKey", period.key)).first();
    if (existing) fail("CONFLICT", `Already signed off for ${period.label} by ${existing.completedByName}`);
    const id = await ctx.db.insert("compliance_signoffs", {
      itemId: item._id,
      locationId: item.locationId,
      periodKey: period.key,
      periodLabel: period.label,
      dueDate: period.end,
      status: args.status,
      notes: args.notes?.trim() || undefined,
      completedAt: new Date().toISOString(),
      completedById: user._id,
      completedByName: user.name ?? "Staff",
    });
    await logAction(ctx, {
      action: "create", resourceType: "compliance_signoff", resourceId: id, resourceLabel: item.title,
      description: `${args.status === "complete" ? "Completed" : "Logged an exception for"} "${item.title}" (${period.label})`,
    });
    return id;
  },
});

/** Undo a sign-off. The person who signed it, or leadership, can undo. */
export const undoSignOff = mutation({
  args: { signoffId: v.id("compliance_signoffs") },
  handler: async (ctx, args) => {
    const signoff = await ctx.db.get("compliance_signoffs", args.signoffId);
    if (!signoff) fail("NOT_FOUND", "Sign-off not found");
    const { item, user } = await requireItem(ctx, signoff.itemId);
    if (signoff.completedById !== user._id && !(await can(ctx, user, "compliance", "manage"))) {
      fail("FORBIDDEN", "Only the person who signed this, or an administrator, can undo it");
    }
    await ctx.db.delete("compliance_signoffs", signoff._id);
    await logAction(ctx, {
      action: "delete", resourceType: "compliance_signoff", resourceId: signoff._id, resourceLabel: item.title,
      description: `Undid sign-off of "${item.title}" (${signoff.periodLabel}) by ${signoff.completedByName}`,
    });
    return null;
  },
});

// ─── Managing the checklist ──────────────────────────────────────────────────

const itemFields = {
  title: v.string(),
  ruleRef: v.string(),
  category: v.string(),
  cadence: complianceCadenceValidator,
  detail: v.optional(v.string()),
  ownerRole: v.string(),
  linkKey: v.optional(complianceLinkValidator),
};

async function requireManager(ctx: MutationCtx, locationId?: Id<"locations">) {
  const scope = await requireStaff(ctx, locationId);
  if (!(await can(ctx, scope.user, "compliance", "manage"))) fail("FORBIDDEN", "Only administrators can change the checklist");
  return scope;
}

function cleanItem(args: { title: string; ruleRef: string; category: string; ownerRole: string; detail?: string }) {
  const problem = validateItem(args);
  if (problem) fail("BAD_REQUEST", problem);
  return {
    title: args.title.trim(), ruleRef: args.ruleRef.trim(), category: args.category.trim(),
    ownerRole: args.ownerRole.trim(), detail: args.detail?.trim() || undefined,
  };
}

async function insertDefaults(ctx: MutationCtx, locationId: Id<"locations">) {
  const existing = await ctx.db.query("compliance_items").withIndex("by_location", (q) => q.eq("locationId", locationId)).first();
  if (existing) return 0;
  for (const [i, d] of DEFAULT_ITEMS.entries()) {
    await ctx.db.insert("compliance_items", { ...d, locationId, sortOrder: i, isActive: true });
  }
  return DEFAULT_ITEMS.length;
}

/** Load the standard Utah checklist into a community that has none. */
export const setUpDefaults = mutation({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const { locationId } = await requireManager(ctx, args.locationId);
    const added = await insertDefaults(ctx, locationId);
    if (added === 0) fail("CONFLICT", "This community already has a checklist");
    return added;
  },
});

/** One-off: give every community the standard checklist. */
export const seedAllLocations = internalMutation({
  args: {},
  handler: async (ctx) => {
    const locations = await ctx.db.query("locations").take(100);
    let total = 0;
    for (const l of locations) total += await insertDefaults(ctx, l._id);
    return total;
  },
});

export const createItem = mutation({
  args: { locationId: v.optional(v.id("locations")), ...itemFields },
  handler: async (ctx, args) => {
    const { locationId } = await requireManager(ctx, args.locationId);
    const fields = cleanItem(args);
    const items = await ctx.db.query("compliance_items").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(200);
    if (items.length >= 200) fail("BAD_REQUEST", "This checklist is full");
    const sortOrder = Math.max(-1, ...items.map((i) => i.sortOrder)) + 1;
    const id = await ctx.db.insert("compliance_items", {
      ...fields, cadence: args.cadence, linkKey: args.linkKey, locationId, sortOrder, isActive: true,
    });
    await logAction(ctx, { action: "create", resourceType: "compliance_item", resourceId: id, resourceLabel: fields.title, description: `Added checklist item "${fields.title}"` });
    return id;
  },
});

export const updateItem = mutation({
  args: { itemId: v.id("compliance_items"), ...itemFields },
  handler: async (ctx, args) => {
    const item = await ctx.db.get("compliance_items", args.itemId);
    if (!item) fail("NOT_FOUND", "Checklist item not found");
    await requireManager(ctx, item.locationId);
    const fields = cleanItem(args);
    // Changing how often it's due would orphan past sign-offs under different period keys
    if (args.cadence !== item.cadence) {
      const signed = await ctx.db.query("compliance_signoffs").withIndex("by_item_and_period", (q) => q.eq("itemId", item._id)).first();
      if (signed) fail("BAD_REQUEST", "This item already has sign-offs. Turn it off and add a new item to change how often it's due.");
    }
    await ctx.db.patch("compliance_items", item._id, { ...fields, cadence: args.cadence, linkKey: args.linkKey });
    await logAction(ctx, { action: "update", resourceType: "compliance_item", resourceId: item._id, resourceLabel: fields.title, description: `Edited checklist item "${fields.title}"` });
    return null;
  },
});

/** Turn an item off (history is kept) or back on. */
export const setActive = mutation({
  args: { itemId: v.id("compliance_items"), isActive: v.boolean() },
  handler: async (ctx, args) => {
    const item = await ctx.db.get("compliance_items", args.itemId);
    if (!item) fail("NOT_FOUND", "Checklist item not found");
    await requireManager(ctx, item.locationId);
    await ctx.db.patch("compliance_items", item._id, { isActive: args.isActive });
    await logAction(ctx, {
      action: "update", resourceType: "compliance_item", resourceId: item._id, resourceLabel: item.title,
      description: `${args.isActive ? "Turned on" : "Turned off"} checklist item "${item.title}"`,
    });
    return null;
  },
});
