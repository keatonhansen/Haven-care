import { mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, canAccessLocation, isCorporate } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { insertCharge } from "./charges.ts";
import { isValidPriceCents, isValidQuantity, type SuggestionSource } from "./chargeLogic.ts";
import { can } from "./permissionGuard.ts";

function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}
const userName = (u: Doc<"users">) => u.name ?? u.email ?? "Staff";
const MAX_PENDING = 200;

type Suggest = {
  leadId: Id<"leads">;
  source: SuggestionSource;
  sourceId: string;
  /** Price list item to bill as; its price is used unless unitPriceCents is given. */
  itemName: string;
  fallbackCategory: Doc<"charge_items">["category"];
  quantity: number;
  unitPriceCents?: number;
  serviceDate: string;
  detail?: string;
  /** Distinguishes several suggestions from one source (a tray and its guest meals). */
  label?: string;
};

/**
 * Queue a charge for billing to confirm. Called when a service finishes.
 * Never throws: a missing price list item or non-resident just means no suggestion.
 */
export async function suggestCharge(ctx: MutationCtx, by: Doc<"users">, s: Suggest): Promise<Id<"charge_suggestions"> | null> {
  const lead = await ctx.db.get(s.leadId);
  if (!lead || (lead.stage !== "moved_in" && lead.stage !== "moved_out")) return null;
  // One suggestion per source, so re-completing or toggling a status doesn't double-bill
  const existing = await ctx.db
    .query("charge_suggestions")
    .withIndex("by_source_and_source_id", (q) => q.eq("source", s.source).eq("sourceId", s.sourceId))
    .first();
  if (existing) return null;

  const items = lead.locationId
    ? await ctx.db.query("charge_items").withIndex("by_location", (q) => q.eq("locationId", lead.locationId!)).take(300)
    : [];
  const item = items.find((i) => i.isActive && i.name === s.itemName);
  const unitPriceCents = s.unitPriceCents ?? item?.priceCents ?? 0;
  return ctx.db.insert("charge_suggestions", {
    leadId: lead._id,
    locationId: lead.locationId,
    source: s.source,
    sourceId: s.sourceId,
    itemId: item?._id,
    description: s.label ?? item?.name ?? s.itemName,
    category: item?.category ?? s.fallbackCategory,
    quantity: s.quantity,
    unit: item?.unit ?? "each",
    unitPriceCents,
    serviceDate: s.serviceDate,
    detail: s.detail?.slice(0, 200),
    createdByName: userName(by),
    status: "pending",
  });
}

/** Drop suggestions billing hasn't acted on yet, e.g. when the order behind them is deleted. */
export async function withdrawSuggestions(ctx: MutationCtx, source: SuggestionSource, sourceId: string) {
  const rows = await ctx.db
    .query("charge_suggestions")
    .withIndex("by_source_and_source_id", (q) => q.eq("source", source).eq("sourceId", sourceId))
    .take(10);
  for (const r of rows) if (r.status === "pending") await ctx.db.delete(r._id);
}

async function requireBilling(ctx: MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) fail("UNAUTHENTICATED", "Not signed in");
  if (!(await can(ctx, user, "billing", "manage"))) fail("FORBIDDEN", "Only the billing office can confirm charges");
  return user;
}

async function loadPending(ctx: MutationCtx, user: Doc<"users">, id: Id<"charge_suggestions">) {
  const s = await ctx.db.get(id);
  if (!s) fail("NOT_FOUND", "Suggestion not found");
  if (!canAccessLocation(user, s.locationId)) fail("FORBIDDEN", "This charge is at another community");
  if (s.status !== "pending") fail("CONFLICT", "This charge was already handled");
  return s;
}

async function confirmOne(ctx: MutationCtx, user: Doc<"users">, s: Doc<"charge_suggestions">, edits: { quantity?: number; unitPriceCents?: number }) {
  const lead = await ctx.db.get(s.leadId);
  if (!lead) fail("NOT_FOUND", "Resident not found");
  const quantity = edits.quantity ?? s.quantity;
  const unitPriceCents = edits.unitPriceCents ?? s.unitPriceCents;
  if (!isValidQuantity(quantity)) fail("BAD_REQUEST", "Enter a quantity greater than 0");
  if (!isValidPriceCents(unitPriceCents)) fail("BAD_REQUEST", "Enter a price between $0 and $10,000");
  const chargeId = await insertCharge(ctx, user, lead, {
    itemId: s.itemId, description: s.description, category: s.category, quantity, unit: s.unit, unitPriceCents,
    serviceDate: s.serviceDate, note: s.detail,
  });
  await ctx.db.patch(s._id, { status: "confirmed", chargeId, decidedByName: userName(user), decidedAt: new Date().toISOString() });
  return chargeId;
}

/** Pending suggestions at a community, newest service first, with resident names. */
export const listPending = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "billing", "manage"))) return null;
    const fallback = isCorporate(user) && !args.locationId && !user.locationId ? (await ctx.db.query("locations").first())?._id : undefined;
    const locationId = args.locationId ?? user.locationId ?? fallback;
    if (!locationId || !canAccessLocation(user, locationId)) return { rows: [], hasMore: false };
    const rows = await ctx.db
      .query("charge_suggestions")
      .withIndex("by_location_and_status", (q) => q.eq("locationId", locationId).eq("status", "pending"))
      .take(MAX_PENDING + 1);
    const page = rows.slice(0, MAX_PENDING);
    const leadIds = [...new Set(page.map((r) => r.leadId))];
    const leads = await Promise.all(leadIds.map((id) => ctx.db.get(id)));
    const names = new Map(leads.flatMap((l) => (l ? [[l._id, { name: `${l.firstName} ${l.lastName}`.trim(), unit: l.unitNumber ?? null }] as const] : [])));
    const out = page
      .map((r) => ({ ...r, residentName: names.get(r.leadId)?.name ?? "Unknown", unitNumber: names.get(r.leadId)?.unit ?? null }))
      .sort((a, b) => b.serviceDate.localeCompare(a.serviceDate) || a.residentName.localeCompare(b.residentName));
    return { rows: out, hasMore: rows.length > MAX_PENDING };
  },
});

export const confirm = mutation({
  args: { id: v.id("charge_suggestions"), quantity: v.optional(v.number()), unitPriceCents: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const user = await requireBilling(ctx);
    const s = await loadPending(ctx, user, args.id);
    return confirmOne(ctx, user, s, args);
  },
});

/** Confirm several at list price in one go (bounded so it stays one small transaction). */
export const confirmMany = mutation({
  args: { ids: v.array(v.id("charge_suggestions")) },
  handler: async (ctx, args) => {
    const user = await requireBilling(ctx);
    if (args.ids.length > 100) fail("BAD_REQUEST", "Confirm up to 100 at a time");
    let done = 0;
    for (const id of args.ids) {
      const s = await ctx.db.get(id);
      // Skip rows someone else already handled rather than failing the whole batch
      if (!s || s.status !== "pending" || !canAccessLocation(user, s.locationId)) continue;
      await confirmOne(ctx, user, s, {});
      done++;
    }
    return done;
  },
});

export const skip = mutation({
  args: { id: v.id("charge_suggestions"), reason: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireBilling(ctx);
    const s = await loadPending(ctx, user, args.id);
    const reason = args.reason?.trim().slice(0, 200) || undefined;
    await ctx.db.patch(s._id, { status: "skipped", skipReason: reason, decidedByName: userName(user), decidedAt: new Date().toISOString() });
    await logAction(ctx, {
      action: "charge_suggestion.skip", resourceType: "charge_suggestion", resourceId: s._id, leadId: s.leadId,
      description: `Skipped suggested charge ${s.description}${reason ? `: ${reason}` : ""}`,
    });
  },
});
