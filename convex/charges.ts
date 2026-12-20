import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, canAccessLocation, isCorporate, defaultLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { can } from "./permissionGuard.ts";
import type { Level } from "./permissionsLogic.ts";
import {
  BILLING_ONLY_CATEGORIES, DEFAULT_ITEMS, chargeCategoryValidator as categoryValidator, chargesForPeriod, formatCents, isDay,
  isValidPriceCents, isValidQuantity, lineAmountCents, sumCents,
} from "./chargeLogic.ts";

const MAX_TEXT = 300;

function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}
const clip = (s: string | undefined, max = MAX_TEXT) => (s?.trim() ? s.trim().slice(0, max) : undefined);
const userName = (u: Doc<"users">) => u.name ?? u.email ?? "Staff";
const residentName = (l: Doc<"leads">) => `${l.firstName} ${l.lastName}`.trim();

async function requireBillingLevel(ctx: QueryCtx, need: Level) {
  const user = await getCurrentUser(ctx);
  if (!user) fail("UNAUTHENTICATED", "Not signed in");
  if (!(await can(ctx, user, "billing", need))) fail("FORBIDDEN", "You don't have permission to do this");
  return user;
}

async function requireLead(ctx: QueryCtx, user: Doc<"users">, leadId: Id<"leads">) {
  const lead = await ctx.db.get(leadId);
  if (!lead) fail("NOT_FOUND", "Resident not found");
  if (!canAccessLocation(user, lead.locationId)) fail("FORBIDDEN", "This resident is at another community");
  return lead;
}

/** The community whose price list to use: the one asked for, the user's own, or (corporate with none) the first. */
async function resolveLocation(ctx: QueryCtx, user: Doc<"users">, requested?: Id<"locations">) {
  const home = defaultLocation(user);
  const fallback = isCorporate(user) && !requested && !home ? (await ctx.db.query("locations").first())?._id : undefined;
  const locationId = requested ?? home ?? fallback;
  if (!locationId || !canAccessLocation(user, locationId)) return null;
  return locationId;
}

// ── Price list ───────────────────────────────────────────────────────────────

export const listItems = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "billing", "edit"))) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return { items: [], locationId: null, canManage: false };
    const canManage = await can(ctx, user, "billing", "manage");
    const all = await ctx.db.query("charge_items").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(300);
    const items = all
      .filter((i) => canManage || (i.isActive && !BILLING_ONLY_CATEGORIES.has(i.category))).sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
    return { items, locationId, canManage };
  },
});

export const seedDefaults = mutation({
  args: { locationId: v.id("locations") },
  handler: async (ctx, args) => {
    const user = await requireBillingLevel(ctx, "manage");
    if (!canAccessLocation(user, args.locationId)) fail("FORBIDDEN", "You can't manage this community");
    const existing = await ctx.db.query("charge_items").withIndex("by_location", (q) => q.eq("locationId", args.locationId)).first();
    if (existing) fail("CONFLICT", "This community already has a price list");
    for (const item of DEFAULT_ITEMS) {
      await ctx.db.insert("charge_items", { ...item, locationId: args.locationId, isActive: true, updatedBy: user._id });
    }
    return DEFAULT_ITEMS.length;
  },
});

export const saveItem = mutation({
  args: {
    id: v.optional(v.id("charge_items")),
    locationId: v.id("locations"),
    name: v.string(),
    category: categoryValidator,
    priceCents: v.number(),
    unit: v.string(),
    isActive: v.boolean(),
  },
  handler: async (ctx, args) => {
    const user = await requireBillingLevel(ctx, "manage");
    if (!canAccessLocation(user, args.locationId)) fail("FORBIDDEN", "You can't manage this community");
    const name = clip(args.name, 80);
    const unit = clip(args.unit, 20) ?? "each";
    if (!name) fail("BAD_REQUEST", "Enter a name");
    if (!isValidPriceCents(args.priceCents)) fail("BAD_REQUEST", "Enter a price between $0 and $10,000");
    const fields = { name, category: args.category, priceCents: args.priceCents, unit, isActive: args.isActive, updatedBy: user._id };
    if (args.id) {
      const item = await ctx.db.get(args.id);
      if (!item || item.locationId !== args.locationId) fail("NOT_FOUND", "Item not found");
      await ctx.db.patch(args.id, fields);
      return args.id;
    }
    return ctx.db.insert("charge_items", { ...fields, locationId: args.locationId });
  },
});

// ── Charges ──────────────────────────────────────────────────────────────────

export const postCharge = mutation({
  args: {
    leadId: v.id("leads"),
    itemId: v.optional(v.id("charge_items")),
    // Custom (non-price-list) charges and price overrides are for billing staff only
    description: v.optional(v.string()),
    category: v.optional(categoryValidator),
    unitPriceCents: v.optional(v.number()),
    quantity: v.number(),
    serviceDate: v.string(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireBillingLevel(ctx, "edit");
    const lead = await requireLead(ctx, user, args.leadId);
    if (lead.stage !== "moved_in" && lead.stage !== "moved_out") fail("BAD_REQUEST", "Charges can only be posted to residents");
    if (!isValidQuantity(args.quantity)) fail("BAD_REQUEST", "Enter a quantity greater than 0");
    if (!isDay(args.serviceDate)) fail("BAD_REQUEST", "Enter a valid date");
    const isBilling = await can(ctx, user, "billing", "manage");

    let description: string, category: Doc<"resident_charges">["category"], unit: string, unitPriceCents: number;
    if (args.itemId) {
      const item = await ctx.db.get(args.itemId);
      if (!item || !item.isActive) fail("NOT_FOUND", "That item is no longer on the price list");
      if (lead.locationId && item.locationId !== lead.locationId) fail("BAD_REQUEST", "That item belongs to another community's price list");
      if (!isBilling && BILLING_ONLY_CATEGORIES.has(item.category)) fail("FORBIDDEN", "Only the billing office can post one-time fees");
      description = item.name;
      category = item.category;
      unit = item.unit;
      unitPriceCents = isBilling && args.unitPriceCents !== undefined ? args.unitPriceCents : item.priceCents;
    } else {
      if (!isBilling) fail("FORBIDDEN", "Pick an item from the price list");
      description = clip(args.description, 80) ?? fail("BAD_REQUEST", "Describe the charge");
      category = args.category ?? "other";
      unit = "each";
      unitPriceCents = args.unitPriceCents ?? fail("BAD_REQUEST", "Enter a price");
    }
    if (!isValidPriceCents(unitPriceCents)) fail("BAD_REQUEST", "Enter a price between $0 and $10,000");

    return insertCharge(ctx, user, lead, {
      itemId: args.itemId, description, category, quantity: args.quantity, unit, unitPriceCents,
      serviceDate: args.serviceDate, note: clip(args.note),
    });
  },
});

type NewCharge = {
  itemId?: Id<"charge_items">; description: string; category: Doc<"resident_charges">["category"];
  quantity: number; unit: string; unitPriceCents: number; serviceDate: string; note?: string;
};

/** Post an unbilled charge and log it. Callers validate the inputs and the user's permission. */
export async function insertCharge(ctx: MutationCtx, user: Doc<"users">, lead: Doc<"leads">, c: NewCharge) {
  const amountCents = lineAmountCents(c.quantity, c.unitPriceCents);
  const id = await ctx.db.insert("resident_charges", {
    leadId: lead._id, locationId: lead.locationId, ...c, amountCents,
    status: "unbilled", postedBy: user._id, postedByName: userName(user), postedAt: new Date().toISOString(),
  });
  await logAction(ctx, {
    action: "charge.post", resourceType: "resident_charge", resourceId: id, leadId: lead._id,
    description: `Charged ${residentName(lead)} ${formatCents(amountCents)} for ${c.description} (${c.quantity} ${c.unit})`,
  });
  return id;
}

export const voidCharge = mutation({
  args: { id: v.id("resident_charges"), reason: v.string() },
  handler: async (ctx, args) => {
    const user = await requireBillingLevel(ctx, "manage");
    const charge = await ctx.db.get(args.id);
    if (!charge) fail("NOT_FOUND", "Charge not found");
    if (!canAccessLocation(user, charge.locationId)) fail("FORBIDDEN", "This charge is at another community");
    if (charge.status !== "unbilled") fail("BAD_REQUEST", "Only unbilled charges can be voided. Void the invoice first.");
    const reason = clip(args.reason) ?? fail("BAD_REQUEST", "Give a reason");
    await ctx.db.patch(args.id, { status: "void", voidedByName: userName(user), voidedAt: new Date().toISOString(), voidReason: reason });
    await logAction(ctx, {
      action: "charge.void", resourceType: "resident_charge", resourceId: args.id, leadId: charge.leadId,
      description: `Voided ${charge.description} (${formatCents(charge.amountCents)}): ${reason}`,
    });
  },
});

export const listForResident = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "billing", "edit"))) return null;
    const lead = await ctx.db.get(args.leadId);
    if (!lead || !canAccessLocation(user, lead.locationId)) return null;
    const canManage = await can(ctx, user, "billing", "manage");
    const byStatus = (status: Doc<"resident_charges">["status"], n: number) =>
      ctx.db.query("resident_charges").withIndex("by_lead_and_status", (q) => q.eq("leadId", args.leadId).eq("status", status)).order("desc").take(n);
    const unbilled = await byStatus("unbilled", 300);
    // Non-billing staff see only what's pending, so they can tell a charge was posted without seeing the account history
    const [billed, voided] = canManage ? await Promise.all([byStatus("billed", 50), byStatus("void", 20)]) : [[], []];
    const sortDesc = (rows: Doc<"resident_charges">[]) => [...rows].sort((a, b) => b.serviceDate.localeCompare(a.serviceDate) || b.postedAt.localeCompare(a.postedAt));
    return {
      unbilled: sortDesc(unbilled),
      unbilledCents: sumCents(unbilled),
      history: sortDesc([...billed, ...voided]),
      canManage,
      locationId: lead.locationId ?? null,
    };
  },
});

/** Every unbilled charge at a community, grouped by resident, for the billing office. */
export const listUnbilledByResident = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "billing", "manage"))) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return { residents: [], locationId: null, totalCents: 0 };
    const charges = await ctx.db
      .query("resident_charges")
      .withIndex("by_location_and_status", (q) => q.eq("locationId", locationId).eq("status", "unbilled"))
      .take(1000);
    const groups = new Map<Id<"leads">, Doc<"resident_charges">[]>();
    for (const c of charges) groups.set(c.leadId, [...(groups.get(c.leadId) ?? []), c]);
    const residents = await Promise.all([...groups.entries()].map(async ([leadId, rows]) => {
      const lead = await ctx.db.get(leadId);
      return {
        leadId,
        name: lead ? residentName(lead) : "Unknown",
        unitNumber: lead?.unitNumber ?? null,
        count: rows.length,
        totalCents: sumCents(rows),
        oldest: rows.reduce((m, r) => (r.serviceDate < m ? r.serviceDate : m), rows[0].serviceDate),
      };
    }));
    residents.sort((a, b) => a.name.localeCompare(b.name));
    return { residents, locationId, totalCents: sumCents(charges) };
  },
});

export const listForInvoice = query({
  args: { invoiceId: v.id("invoices") },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "billing", "manage"))) return null;
    const rows = await ctx.db.query("resident_charges").withIndex("by_invoice", (q) => q.eq("invoiceId", args.invoiceId)).take(500);
    if (rows[0] && !canAccessLocation(user, rows[0].locationId)) return null;
    return rows.sort((a, b) => a.serviceDate.localeCompare(b.serviceDate));
  },
});

// ── Invoice helpers (used by billing.ts) ─────────────────────────────────────

/** Attach a resident's unbilled charges dated on or before periodEnd to an invoice. Returns the extras total in cents. */
export async function attachCharges(ctx: MutationCtx, leadId: Id<"leads">, invoiceId: Id<"invoices">, periodEnd: string) {
  const rows = await ctx.db
    .query("resident_charges")
    .withIndex("by_lead_and_status", (q) => q.eq("leadId", leadId).eq("status", "unbilled"))
    .take(500);
  const picked = chargesForPeriod(rows, periodEnd);
  for (const r of picked) await ctx.db.patch(r._id, { status: "billed", invoiceId });
  return sumCents(picked);
}

/** Put an invoice's charges back to unbilled so they land on the next invoice. */
export async function releaseCharges(ctx: MutationCtx, invoiceId: Id<"invoices">) {
  const rows = await ctx.db.query("resident_charges").withIndex("by_invoice", (q) => q.eq("invoiceId", invoiceId)).take(500);
  for (const r of rows) await ctx.db.patch(r._id, { status: "unbilled", invoiceId: undefined });
  return rows.length;
}

/** Preview of what a new invoice would pick up. */
export const previewForPeriod = query({
  args: { leadId: v.id("leads"), periodEnd: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "billing", "manage"))) return null;
    const lead = await ctx.db.get(args.leadId);
    if (!lead || !canAccessLocation(user, lead.locationId)) return null;
    const rows = await ctx.db
      .query("resident_charges")
      .withIndex("by_lead_and_status", (q) => q.eq("leadId", args.leadId).eq("status", "unbilled"))
      .take(500);
    const picked = chargesForPeriod(rows, args.periodEnd);
    return { count: picked.length, totalCents: sumCents(picked) };
  },
});
