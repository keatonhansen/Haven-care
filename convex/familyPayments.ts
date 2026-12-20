import { stableToken } from "./authIdentity";
import { v, ConvexError } from "convex/values";
import { internalQuery, internalMutation } from "./_generated/server";
import { query, publicQuery } from "./residentServer";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { internal } from "./_generated/api";
import { logAction } from "./auditLog.ts";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";
import { can } from "./permissionGuard.ts";
import { FAMILY_VISIBLE, nextCheckDelay, payBlocker, toCents } from "./familyPaymentsLogic.ts";

/** A recent unsettled checkout blocks a second one so a family isn't charged twice. */
const RECENT_PENDING_MS = 30 * 60 * 1000;

/** The signed-in family member's active, billing-enabled access to this resident, or null. */
export async function familyBillingAccess(ctx: QueryCtx | MutationCtx, leadId: Id<"leads">) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  const entries = await ctx.db
    .query("family_access")
    .withIndex("by_lead", (q) => q.eq("leadId", leadId))
    .take(50);
  return (
    entries.find(
      (e) =>
        e.active &&
        e.billingAccess === true &&
        (e.tokenIdentifier === stableToken(identity) || (!!identity.email && e.inviteEmail === identity.email)),
    ) ?? null
  );
}

async function recentPending(ctx: QueryCtx | MutationCtx, invoiceId: Id<"invoices">) {
  const pending = await ctx.db
    .query("family_payments")
    .withIndex("by_invoice_and_status", (q) => q.eq("invoiceId", invoiceId).eq("status", "pending"))
    .take(10);
  return pending.find((p) => Date.now() - p._creationTime < RECENT_PENDING_MS) ?? null;
}

// ─── Family: statement ──────────────────────────────────────────────────────

export const statement = publicQuery({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const access = await familyBillingAccess(ctx, args.leadId);
    if (!access) return null;
    const invoices = await ctx.db
      .query("invoices")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .order("desc")
      .take(36);
    const visible = invoices.filter((i) => (FAMILY_VISIBLE as readonly string[]).includes(i.status)).slice(0, 24);
    const rows = await Promise.all(
      visible.map(async (i) => ({
        _id: i._id,
        invoiceNumber: i.invoiceNumber,
        periodStart: i.periodStart,
        periodEnd: i.periodEnd,
        dueDate: i.dueDate ?? null,
        status: i.status,
        roomCharge: i.roomCharge,
        careCharge: i.careCharge,
        otherCharge: i.otherCharge ?? 0,
        otherLabel: i.otherLabel ?? null,
        extrasCharge: i.extrasCharge ?? 0,
        totalAmount: i.totalAmount,
        paidDate: i.paidDate ?? null,
        paidOnline: i.paidOnline === true,
        blocker: payBlocker(i),
        processing: i.status !== "paid" && !!(await recentPending(ctx, i._id)),
      })),
    );
    const balanceCents = rows.filter((r) => r.status !== "paid").reduce((s, r) => s + toCents(r.totalAmount), 0);
    const payments = await ctx.db
      .query("family_payments")
      .withIndex("by_family_and_status", (q) => q.eq("familyAccessId", access._id).eq("status", "paid"))
      .order("desc")
      .take(10);
    return {
      balanceCents,
      invoices: rows,
      payments: payments.map((p) => ({ _id: p._id, invoiceNumber: p.invoiceNumber, amountCents: p.amountCents, paidAt: p.paidAt ?? null })),
    };
  },
});

/** Cheap check so the portal only shows the Statement tab to billing-enabled family. */
export const hasBillingAccess = publicQuery({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => !!(await familyBillingAccess(ctx, args.leadId)),
});

// ─── Checkout plumbing (called from the Node action) ─────────────────────────

export const checkoutContext = internalQuery({
  args: { invoiceId: v.id("invoices") },
  handler: async (ctx, args) => {
    const invoice = await ctx.db.get("invoices", args.invoiceId);
    if (!invoice) throw new ConvexError({ message: "Statement not found", code: "NOT_FOUND" });
    const access = await familyBillingAccess(ctx, invoice.leadId);
    if (!access) throw new ConvexError({ message: "You don't have billing access for this resident", code: "FORBIDDEN" });
    const blocker = payBlocker(invoice);
    if (blocker) throw new ConvexError({ message: blocker, code: "BAD_REQUEST" });
    if (await recentPending(ctx, invoice._id)) {
      throw new ConvexError({ message: "A payment for this statement is already in progress. Please check back in a few minutes.", code: "CONFLICT" });
    }
    const identity = await ctx.auth.getUserIdentity();
    const lead = await ctx.db.get("leads", invoice.leadId);
    return {
      accessId: access._id,
      customerId: access.commerceCustomerId ?? null,
      payerName: access.name,
      payerEmail: identity?.email ?? access.inviteEmail,
      amountCents: toCents(invoice.totalAmount),
      invoiceNumber: invoice.invoiceNumber,
      leadId: invoice.leadId,
      locationId: lead?.locationId,
      residentName: lead ? `${lead.firstName} ${lead.lastName}` : "Resident",
    };
  },
});

export const saveCustomer = internalMutation({
  args: { accessId: v.id("family_access"), customerId: v.string() },
  handler: async (ctx, args) => {
    await ctx.db.patch("family_access", args.accessId, { commerceCustomerId: args.customerId });
    return null;
  },
});

export const recordPending = internalMutation({
  args: {
    invoiceId: v.id("invoices"),
    accessId: v.id("family_access"),
    checkoutSessionId: v.string(),
    customerId: v.string(),
  },
  handler: async (ctx, args) => {
    const invoice = await ctx.db.get("invoices", args.invoiceId);
    const access = await ctx.db.get("family_access", args.accessId);
    if (!invoice || !access) throw new ConvexError({ message: "Statement not found", code: "NOT_FOUND" });
    const lead = await ctx.db.get("leads", invoice.leadId);
    const id = await ctx.db.insert("family_payments", {
      leadId: invoice.leadId,
      locationId: lead?.locationId,
      invoiceId: invoice._id,
      invoiceNumber: invoice.invoiceNumber,
      residentName: lead ? `${lead.firstName} ${lead.lastName}` : "Resident",
      familyAccessId: access._id,
      payerName: access.name,
      // Fulfil exactly what was sent to checkout, not whatever the invoice says later
      amountCents: toCents(invoice.totalAmount),
      customerId: args.customerId,
      checkoutSessionId: args.checkoutSessionId,
      status: "pending",
      checks: 0,
    });
    const delay = nextCheckDelay(0, Date.now(), Date.now());
    if (delay !== null) await ctx.scheduler.runAfter(delay, internal.familyPaymentsActions.verifyPayment, { paymentId: id });
    return id;
  },
});

export const getPayment = internalQuery({
  args: { paymentId: v.id("family_payments") },
  handler: async (ctx, args) => ctx.db.get("family_payments", args.paymentId),
});

export const myPending = internalQuery({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args): Promise<Id<"family_payments">[]> => {
    const access = await familyBillingAccess(ctx, args.leadId);
    if (!access) return [];
    const rows = await ctx.db
      .query("family_payments")
      .withIndex("by_family_and_status", (q) => q.eq("familyAccessId", access._id).eq("status", "pending"))
      .take(5);
    return rows.map((r) => r._id);
  },
});

/** Applies a verified checkout result exactly once. */
export async function applyOutcome(
  ctx: MutationCtx,
  payment: Doc<"family_payments">,
  outcome: "paid" | "expired" | "failed" | "pending",
) {
  if (payment.status !== "pending") return;
  if (outcome === "pending") {
    const checks = payment.checks + 1;
    await ctx.db.patch("family_payments", payment._id, { checks });
    const delay = nextCheckDelay(checks, payment._creationTime, Date.now());
    if (delay !== null) await ctx.scheduler.runAfter(delay, internal.familyPaymentsActions.verifyPayment, { paymentId: payment._id });
    return;
  }
  if (outcome !== "paid") {
    await ctx.db.patch("family_payments", payment._id, { status: outcome });
    return;
  }
  const now = new Date().toISOString();
  const invoice = await ctx.db.get("invoices", payment.invoiceId);
  // Only settle an invoice that is still open; otherwise billing has to refund or apply it by hand
  const applied = !!invoice && payBlocker(invoice) === null;
  await ctx.db.patch("family_payments", payment._id, { status: "paid", paidAt: now, appliedToInvoice: applied });
  if (invoice && applied) {
    await ctx.db.patch("invoices", invoice._id, {
      status: "paid",
      paidDate: now.slice(0, 10),
      paidAmount: payment.amountCents / 100,
      paidOnline: true,
    });
  }
  await logAction(ctx, {
    action: "payment",
    resourceType: "billing",
    resourceId: payment.invoiceId,
    resourceLabel: payment.invoiceNumber,
    after: { amountCents: payment.amountCents, appliedToInvoice: applied },
    description: applied
      ? `${payment.payerName} paid ${payment.invoiceNumber} online`
      : `${payment.payerName} paid online, but ${payment.invoiceNumber} was no longer open. Needs review.`,
    leadId: payment.leadId,
  });
}

export const settle = internalMutation({
  args: {
    paymentId: v.id("family_payments"),
    outcome: v.union(v.literal("paid"), v.literal("expired"), v.literal("failed"), v.literal("pending")),
  },
  handler: async (ctx, args) => {
    const payment = await ctx.db.get("family_payments", args.paymentId);
    if (payment) await applyOutcome(ctx, payment, args.outcome);
    return null;
  },
});

// ─── Staff: online payments list ─────────────────────────────────────────────

export const staffList = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "billing", "manage"))) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return [];
    const rows = await ctx.db
      .query("family_payments")
      .withIndex("by_location", (q) => q.eq("locationId", locationId))
      .order("desc")
      .take(50);
    return rows.map((p) => ({
      _id: p._id,
      leadId: p.leadId,
      invoiceNumber: p.invoiceNumber,
      residentName: p.residentName,
      payerName: p.payerName,
      amountCents: p.amountCents,
      status: p.status,
      paidAt: p.paidAt ?? null,
      startedAt: new Date(p._creationTime).toISOString(),
      needsReview: p.status === "paid" && p.appliedToInvoice === false,
    }));
  },
});
