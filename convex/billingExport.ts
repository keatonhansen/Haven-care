import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";
import { fail } from "./maintenanceAccess.ts";
import { logAction } from "./auditLog.ts";
import { can, requireLevel } from "./permissionGuard.ts";
import {
  ACCOUNT_DEFS, FORMAT_LABELS, cleanAccounts, cleanCustomerId, exportFileName, exportFormatValidator, exportKindValidator,
  inMonth, invoiceLines, isMonth, journalRows, paymentLine, quickbooksRows, resolveAccounts,
  type Customer, type ExportFormat, type ExportLine,
} from "./billingExportLogic.ts";

// Residents billed in a month: current and recently moved out. Capped so one export stays in one transaction.
const MAX_RESIDENTS = 400;
const INVOICES_PER_RESIDENT = 36;

async function billingManager(ctx: QueryCtx | MutationCtx, requested: Id<"locations"> | undefined) {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Please sign in");
  await requireLevel(ctx, user, "billing", "manage", "You don't have permission to export billing");
  const locationId = await resolveLocation(ctx, user, requested);
  if (!locationId) return fail("FORBIDDEN", "You don't have access to that community");
  return { user, locationId, byName: user.name ?? user.email ?? "Staff" };
}

const settingsFor = (ctx: QueryCtx, locationId: Id<"locations">) =>
  ctx.db.query("billing_export_settings").withIndex("by_location", (q) => q.eq("locationId", locationId)).first();

async function residentsAt(ctx: QueryCtx, locationId: Id<"locations">) {
  const [current, past] = await Promise.all(
    (["moved_in", "moved_out"] as const).map((stage) =>
      ctx.db.query("leads").withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", stage)).take(MAX_RESIDENTS),
    ),
  );
  return { current, all: [...current, ...past] };
}

async function linksAt(ctx: QueryCtx, locationId: Id<"locations">) {
  const rows = await ctx.db.query("billing_customer_links").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(MAX_RESIDENTS * 2);
  return new Map(rows.map((r) => [r.leadId, r]));
}

const fullName = (l: Doc<"leads">) => `${l.firstName} ${l.lastName}`.trim();

/** Account names, file format, and the residents with their customer IDs in the accounting software. */
export const setup = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    if (!(await can(ctx, user, "billing", "manage"))) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return null;
    const [location, settings, { current }, links, integration] = await Promise.all([
      ctx.db.get("locations", locationId),
      settingsFor(ctx, locationId),
      residentsAt(ctx, locationId),
      linksAt(ctx, locationId),
      ctx.db.query("integrations").withIndex("by_location_and_system", (q) => q.eq("locationId", locationId).eq("system", "billing")).first(),
    ]);
    const accounts = resolveAccounts(settings?.accounts);
    return {
      locationId,
      locationName: location?.name ?? "Community",
      vendorName: integration?.vendorName ?? null,
      connectionOff: integration ? !integration.enabled : false,
      format: settings?.format ?? (/quickbooks/i.test(integration?.vendorName ?? "") ? "quickbooks" : "journal"),
      accounts: ACCOUNT_DEFS.map((a) => ({ key: a.key, label: a.label, fallback: a.fallback, name: accounts[a.key] })),
      residents: current
        .map((l) => ({ leadId: l._id, name: fullName(l), unitNumber: l.unitNumber ?? null, externalId: links.get(l._id)?.externalId ?? "" }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  },
});

export const saveSettings = mutation({
  args: { locationId: v.optional(v.id("locations")), format: exportFormatValidator, accounts: v.record(v.string(), v.string()) },
  handler: async (ctx, args) => {
    const { locationId, byName } = await billingManager(ctx, args.locationId);
    const cleaned = cleanAccounts(args.accounts);
    if (!cleaned.ok) return fail("BAD_REQUEST", cleaned.message);
    const existing = await settingsFor(ctx, locationId);
    const fields = { accounts: cleaned.value, format: args.format, updatedAt: new Date().toISOString(), updatedByName: byName };
    if (existing) await ctx.db.patch("billing_export_settings", existing._id, fields);
    else await ctx.db.insert("billing_export_settings", { locationId, ...fields });
    await logAction(ctx, {
      action: "update", resourceType: "billing", resourceId: `${locationId}:export_settings`, resourceLabel: "Accounting export settings",
      before: existing ? { format: existing.format, accounts: existing.accounts } : undefined,
      after: { format: args.format, accounts: cleaned.value },
      description: "Updated accounting export settings",
    });
    return null;
  },
});

/** Link a resident to their customer record in the accounting software. Empty removes the link. */
export const setCustomerId = mutation({
  args: { locationId: v.optional(v.id("locations")), leadId: v.id("leads"), externalId: v.string() },
  handler: async (ctx, args) => {
    const { locationId, byName } = await billingManager(ctx, args.locationId);
    const lead = await ctx.db.get("leads", args.leadId);
    if (!lead || lead.locationId !== locationId) return fail("NOT_FOUND", "Resident not found at this community");
    const cleaned = cleanCustomerId(args.externalId);
    if (!cleaned.ok) return fail("BAD_REQUEST", cleaned.message);
    const existing = await ctx.db.query("billing_customer_links").withIndex("by_lead", (q) => q.eq("leadId", args.leadId)).first();
    if ((existing?.externalId ?? "") === cleaned.value) return null;
    if (!cleaned.value) {
      if (existing) await ctx.db.delete("billing_customer_links", existing._id);
    } else if (existing) {
      await ctx.db.patch("billing_customer_links", existing._id, { externalId: cleaned.value, locationId, updatedAt: new Date().toISOString(), updatedByName: byName });
    } else {
      await ctx.db.insert("billing_customer_links", { locationId, leadId: args.leadId, externalId: cleaned.value, updatedAt: new Date().toISOString(), updatedByName: byName });
    }
    await logAction(ctx, {
      action: "update", resourceType: "billing", resourceId: args.leadId, resourceLabel: fullName(lead), leadId: args.leadId,
      before: { customerId: existing?.externalId ?? null }, after: { customerId: cleaned.value || null },
      description: cleaned.value ? `Linked to accounting customer ${cleaned.value}` : "Removed accounting customer link",
    });
    return null;
  },
});

/**
 * Builds a month's invoices or payments as spreadsheet rows. A mutation so every export of
 * financial data is recorded in the audit log and the Software Connections sync log.
 */
export const exportMonth = mutation({
  args: { locationId: v.optional(v.id("locations")), month: v.string(), kind: exportKindValidator, format: exportFormatValidator },
  handler: async (ctx, args) => {
    const { locationId, byName } = await billingManager(ctx, args.locationId);
    if (!isMonth(args.month)) return fail("BAD_REQUEST", "Pick a month");
    const [location, settings, { all }, links] = await Promise.all([
      ctx.db.get("locations", locationId), settingsFor(ctx, locationId), residentsAt(ctx, locationId), linksAt(ctx, locationId),
    ]);
    const accounts = resolveAccounts(settings?.accounts);
    // Payments always use the journal layout; QuickBooks' invoice import only takes invoices
    const format: ExportFormat = args.kind === "payments" ? "journal" : args.format;

    const lines: ExportLine[] = [];
    let count = 0;
    let missingIds = 0;
    for (const lead of all) {
      const invoices = await ctx.db.query("invoices").withIndex("by_lead", (q) => q.eq("leadId", lead._id)).order("desc").take(INVOICES_PER_RESIDENT);
      const customer: Customer = { name: fullName(lead), id: links.get(lead._id)?.externalId ?? "" };
      let used = false;
      for (const inv of invoices) {
        if (args.kind === "invoices") {
          if (inv.status === "draft" || inv.status === "void" || !inMonth(inv.periodStart, args.month)) continue;
          const charges = await ctx.db.query("resident_charges").withIndex("by_invoice", (q) => q.eq("invoiceId", inv._id)).take(500);
          lines.push(...invoiceLines(inv, charges, customer, accounts));
        } else {
          if (inv.status !== "paid" || !inv.paidDate || !inMonth(inv.paidDate, args.month)) continue;
          lines.push(paymentLine({ invoiceNumber: inv.invoiceNumber, paidDate: inv.paidDate, amount: inv.paidAmount ?? inv.totalAmount, online: !!inv.paidOnline }, customer, accounts));
        }
        count++;
        used = true;
      }
      if (used && !customer.id) missingIds++;
    }
    lines.sort((a, b) => a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref));
    const rows = format === "quickbooks" ? quickbooksRows(lines) : journalRows(args.kind, lines, accounts);
    const totalCents = lines.reduce((s, l) => s + l.amountCents, 0);
    const locationName = location?.name ?? "Community";

    if (count > 0) {
      const message = `Exported ${count} ${args.kind === "invoices" ? "invoice" : "payment"}${count === 1 ? "" : "s"} for ${args.month} (${FORMAT_LABELS[format]})`;
      await ctx.db.insert("integration_events", { locationId, system: "billing", kind: "sync", message, at: new Date().toISOString(), byName });
      await logAction(ctx, {
        action: "export", resourceType: "billing", resourceId: `${locationId}:${args.month}:${args.kind}`, resourceLabel: `${args.month} ${args.kind}`,
        description: `${message} at ${locationName}`,
      });
    }
    return { rows, count, totalCents, missingIds, format, fileName: exportFileName(locationName, args.month, args.kind, format) };
  },
});
