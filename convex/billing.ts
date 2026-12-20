import { stableToken } from "./authIdentity";
import { mutation, query } from "./residentServer";
import { v } from "convex/values";
import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import { attachCharges, releaseCharges } from "./charges.ts";
import { can } from "./permissionGuard.ts";

async function getUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
    .unique();
}

const invoiceStatusValidator = v.union(
  v.literal("draft"),
  v.literal("sent"),
  v.literal("paid"),
  v.literal("overdue"),
  v.literal("void"),
);

// ── Billing Rates ────────────────────────────────────────────────────────────

export const getRate = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return null;
    if (!(await can(ctx, user, "billing", "manage"))) return null;

    return ctx.db
      .query("billing_rates")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .order("desc")
      .first();
  },
});

export const upsertRate = mutation({
  args: {
    leadId: v.id("leads"),
    roomRate: v.number(),
    careRate: v.number(),
    otherRate: v.optional(v.number()),
    otherLabel: v.optional(v.string()),
    effectiveDate: v.string(),
    notes: v.optional(v.string()),
    apartment: v.optional(v.string()),
    careLevel: v.optional(v.string()),
    medLevel: v.optional(v.string()),
    incontinenceLevel: v.optional(v.string()),
    addons: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    if (!(await can(ctx, user, "billing", "manage")))
      throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
    const picks = {
      apartment: args.apartment, careLevel: args.careLevel, medLevel: args.medLevel,
      incontinenceLevel: args.incontinenceLevel, addons: args.addons?.length ? args.addons.slice(0, 20) : undefined,
    };

    // Check if there's already a rate for this lead; if so, update it
    const existing = await ctx.db
      .query("billing_rates")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .order("desc")
      .first();

    if (existing) {
      await ctx.db.patch(existing._id, {
        roomRate: args.roomRate,
        careRate: args.careRate,
        otherRate: args.otherRate,
        otherLabel: args.otherLabel,
        effectiveDate: args.effectiveDate,
        notes: args.notes,
        ...picks,
        updatedBy: user._id,
      });
      return existing._id;
    }

    return ctx.db.insert("billing_rates", {
      leadId: args.leadId,
      roomRate: args.roomRate,
      careRate: args.careRate,
      otherRate: args.otherRate,
      otherLabel: args.otherLabel,
      effectiveDate: args.effectiveDate,
      notes: args.notes,
      ...picks,
      createdBy: user._id,
    });
  },
});

// ── Invoices ──────────────────────────────────────────────────────────────────

export const listInvoices = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return [];
    if (!(await can(ctx, user, "billing", "manage"))) return [];

    return ctx.db
      .query("invoices")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .order("desc")
      .collect();
  },
});

export const listAllInvoices = query({
  args: { status: v.optional(invoiceStatusValidator) },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return [];
    if (!(await can(ctx, user, "billing", "manage"))) return [];

    let invoices;
    if (args.status) {
      invoices = await ctx.db
        .query("invoices")
        .withIndex("by_status", (q) => q.eq("status", args.status!))
        .order("desc")
        .collect();
    } else {
      invoices = await ctx.db.query("invoices").order("desc").collect();
    }

    // Enrich with resident name
    return Promise.all(
      invoices.map(async (inv) => {
        const lead = await ctx.db.get(inv.leadId);
        return {
          ...inv,
          residentName: lead ? `${lead.firstName} ${lead.lastName}` : "Unknown",
          unitNumber: lead?.unitNumber ?? null,
        };
      }),
    );
  },
});

/** Generate a unique invoice number like INV-2025-007 */
async function nextInvoiceNumber(ctx: MutationCtx): Promise<string> {
  const year = new Date().getFullYear();
  const allThisYear = await ctx.db
    .query("invoices")
    .collect();
  const thisYear = allThisYear.filter((inv) => inv.invoiceNumber.includes(String(year)));
  const seq = String(thisYear.length + 1).padStart(3, "0");
  return `INV-${year}-${seq}`;
}

export const createInvoice = mutation({
  args: {
    leadId: v.id("leads"),
    periodStart: v.string(),
    periodEnd: v.string(),
    roomCharge: v.number(),
    careCharge: v.number(),
    otherCharge: v.optional(v.number()),
    otherLabel: v.optional(v.string()),
    dueDate: v.optional(v.string()),
    notes: v.optional(v.string()),
    includeCharges: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    if (!(await can(ctx, user, "billing", "manage")))
      throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });

    const { includeCharges, ...fields } = args;
    const baseTotal = args.roomCharge + args.careCharge + (args.otherCharge ?? 0);
    const invoiceNumber = await nextInvoiceNumber(ctx);

    const id = await ctx.db.insert("invoices", {
      ...fields,
      invoiceNumber,
      totalAmount: baseTotal,
      status: "draft",
      createdBy: user._id,
    });
    if (includeCharges) {
      const extrasCents = await attachCharges(ctx, args.leadId, id, args.periodEnd);
      if (extrasCents > 0) {
        await ctx.db.patch(id, { extrasCharge: extrasCents / 100, totalAmount: Math.round(baseTotal * 100 + extrasCents) / 100 });
      }
    }
    return id;
  },
});

export const updateInvoiceStatus = mutation({
  args: {
    id: v.id("invoices"),
    status: invoiceStatusValidator,
    paidDate: v.optional(v.string()),
    paidAmount: v.optional(v.number()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    if (!(await can(ctx, user, "billing", "manage")))
      throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });

    const { id, ...rest } = args;
    const inv = await ctx.db.get(id);
    if (!inv) throw new ConvexError({ message: "Invoice not found", code: "NOT_FOUND" });
    // Voiding releases the extras so they bill on the next invoice instead of being lost
    if (args.status === "void" && inv.status !== "void" && inv.extrasCharge) {
      await releaseCharges(ctx, id);
      await ctx.db.patch(id, { ...rest, totalAmount: Math.round((inv.totalAmount - inv.extrasCharge) * 100) / 100, extrasCharge: undefined, updatedBy: user._id });
      return;
    }
    await ctx.db.patch(id, { ...rest, updatedBy: user._id });
  },
});

export const deleteInvoice = mutation({
  args: { id: v.id("invoices") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    if (!(await can(ctx, user, "billing", "manage")))
      throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });

    const inv = await ctx.db.get(args.id);
    if (!inv) throw new ConvexError({ message: "Invoice not found", code: "NOT_FOUND" });
    if (inv.status === "paid")
      throw new ConvexError({ message: "Cannot delete a paid invoice", code: "BAD_REQUEST" });

    await releaseCharges(ctx, args.id);
    await ctx.db.delete(args.id);
  },
});

// ── Billing summary for a resident ───────────────────────────────────────────

export const getBillingSummary = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return null;
    if (!(await can(ctx, user, "billing", "manage"))) return null;

    const invoices = await ctx.db
      .query("invoices")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .collect();

    const totalBilled = invoices.reduce((s, i) => s + i.totalAmount, 0);
    const totalPaid = invoices
      .filter((i) => i.status === "paid")
      .reduce((s, i) => s + (i.paidAmount ?? i.totalAmount), 0);
    const totalOutstanding = invoices
      .filter((i) => ["draft", "sent", "overdue"].includes(i.status))
      .reduce((s, i) => s + i.totalAmount, 0);
    const overdueCount = invoices.filter((i) => i.status === "overdue").length;

    return { totalBilled, totalPaid, totalOutstanding, overdueCount, invoiceCount: invoices.length };
  },
});
