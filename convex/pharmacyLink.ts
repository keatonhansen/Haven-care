import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";
import { fail } from "./maintenanceAccess.ts";
import { logAction } from "./auditLog.ts";
import { can } from "./permissionGuard.ts";
import { requireClinicalUser } from "./physicianOrders.ts";
import {
  MAX_RECONCILE_ROWS, cleanPatientId, orderFileName, orderRow, reconcile, type EmarResident,
} from "./pharmacyLinkLogic.ts";

const MAX_RESIDENTS = 500;
const MAX_ORDERS = 200;

async function pharmacyUser(ctx: QueryCtx | MutationCtx, requested: Id<"locations"> | undefined) {
  const user = await requireClinicalUser(ctx);
  const locationId = await resolveLocation(ctx, user, requested);
  if (!locationId) return fail("FORBIDDEN", "You don't have access to that community");
  return { user, locationId, byName: user.name ?? user.email ?? "Staff" };
}

const fullName = (l: Doc<"leads">) => `${l.firstName} ${l.lastName}`.trim();

const currentResidents = (ctx: QueryCtx, locationId: Id<"locations">) =>
  ctx.db.query("leads").withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "moved_in")).take(MAX_RESIDENTS);

async function patientIds(ctx: QueryCtx, locationId: Id<"locations">) {
  const rows = await ctx.db.query("pharmacy_patient_links").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(MAX_RESIDENTS * 2);
  return new Map(rows.map((r) => [r.leadId, r.externalId]));
}

/** Matched orders waiting on the pharmacy at this community */
async function ordersToFill(ctx: QueryCtx, locationId: Id<"locations">) {
  const rows = await ctx.db.query("physician_orders").withIndex("by_status", (q) => q.eq("status", "processing")).order("desc").take(MAX_ORDERS);
  return rows.filter((o) => o.locationId === locationId && o.leadId);
}

async function logSync(ctx: MutationCtx, locationId: Id<"locations">, byName: string, message: string, resourceId: string) {
  await ctx.db.insert("integration_events", { locationId, system: "pharmacy", kind: "sync", message, at: new Date().toISOString(), byName });
  await logAction(ctx, { action: "export", resourceType: "pharmacy", resourceId, resourceLabel: "Pharmacy hand-off", description: message });
}

export const setup = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "pharmacy_orders", "edit"))) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return null;
    const [location, residents, ids, orders, integration] = await Promise.all([
      ctx.db.get("locations", locationId),
      currentResidents(ctx, locationId),
      patientIds(ctx, locationId),
      ordersToFill(ctx, locationId),
      ctx.db.query("integrations").withIndex("by_location_and_system", (q) => q.eq("locationId", locationId).eq("system", "pharmacy")).first(),
    ]);
    return {
      locationId,
      locationName: location?.name ?? "Community",
      vendorName: integration?.vendorName ?? null,
      connectionOff: integration ? !integration.enabled : false,
      unsentOrders: orders.filter((o) => !o.sentToPharmacyAt).length,
      sentOrders: orders.filter((o) => o.sentToPharmacyAt).length,
      residents: residents
        .map((l) => ({ leadId: l._id, name: fullName(l), unitNumber: l.unitNumber ?? null, externalId: ids.get(l._id) ?? "" }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  },
});

/** Link a resident to their patient record in the pharmacy system. Empty removes the link. */
export const setPatientId = mutation({
  args: { locationId: v.optional(v.id("locations")), leadId: v.id("leads"), externalId: v.string() },
  handler: async (ctx, args) => {
    const { locationId, byName } = await pharmacyUser(ctx, args.locationId);
    const lead = await ctx.db.get("leads", args.leadId);
    if (!lead || lead.locationId !== locationId) return fail("NOT_FOUND", "Resident not found at this community");
    const cleaned = cleanPatientId(args.externalId);
    if (!cleaned.ok) return fail("BAD_REQUEST", cleaned.message);
    const existing = await ctx.db.query("pharmacy_patient_links").withIndex("by_lead", (q) => q.eq("leadId", args.leadId)).first();
    if ((existing?.externalId ?? "") === cleaned.value) return null;
    const now = new Date().toISOString();
    if (!cleaned.value) {
      if (existing) await ctx.db.delete("pharmacy_patient_links", existing._id);
    } else if (existing) {
      await ctx.db.patch("pharmacy_patient_links", existing._id, { externalId: cleaned.value, locationId, updatedAt: now, updatedByName: byName });
    } else {
      await ctx.db.insert("pharmacy_patient_links", { locationId, leadId: args.leadId, externalId: cleaned.value, updatedAt: now, updatedByName: byName });
    }
    await logAction(ctx, {
      action: "update", resourceType: "pharmacy", resourceId: args.leadId, resourceLabel: fullName(lead), leadId: args.leadId,
      before: { patientId: existing?.externalId ?? null }, after: { patientId: cleaned.value || null },
      description: cleaned.value ? `Linked to pharmacy patient ${cleaned.value}` : "Removed pharmacy patient link",
    });
    return null;
  },
});

/**
 * Order sheet for the pharmacy: matched orders waiting to be filled. Marks them sent so the
 * next sheet only has new ones (unless includeSent). A mutation so every hand-off is logged.
 */
export const exportOrders = mutation({
  args: { locationId: v.optional(v.id("locations")), includeSent: v.boolean() },
  handler: async (ctx, args) => {
    const { locationId, byName } = await pharmacyUser(ctx, args.locationId);
    const [location, ids, all] = await Promise.all([ctx.db.get("locations", locationId), patientIds(ctx, locationId), ordersToFill(ctx, locationId)]);
    const orders = (args.includeSent ? all : all.filter((o) => !o.sentToPharmacyAt)).reverse(); // oldest first
    const now = new Date().toISOString();
    const rows = [];
    let missingIds = 0;
    for (const o of orders) {
      const lead = o.leadId ? await ctx.db.get("leads", o.leadId) : null;
      if (!lead) continue;
      const patientId = ids.get(lead._id) ?? "";
      if (!patientId) missingIds++;
      rows.push(orderRow(o, { name: fullName(lead), dob: lead.dateOfBirth ?? "", unit: lead.unitNumber ?? "", patientId }));
      if (!o.sentToPharmacyAt) await ctx.db.patch("physician_orders", o._id, { sentToPharmacyAt: now });
    }
    if (rows.length > 0) {
      await logSync(ctx, locationId, byName, `Sent ${rows.length} order${rows.length === 1 ? "" : "s"} to the pharmacy`, `${locationId}:orders:${now}`);
    }
    return { rows, count: rows.length, missingIds, fileName: orderFileName(location?.name ?? "Community", now) };
  },
});

const pharmacyRowValidator = v.object({ record: v.number(), patientId: v.string(), name: v.string(), medication: v.string(), dose: v.string() });

/** Compare the pharmacy's active medication list (parsed in the browser) with the eMAR. */
export const checkMedList = mutation({
  args: { locationId: v.optional(v.id("locations")), rows: v.array(pharmacyRowValidator) },
  handler: async (ctx, args) => {
    const { locationId, byName } = await pharmacyUser(ctx, args.locationId);
    if (args.rows.length === 0) return fail("BAD_REQUEST", "The file has no medication rows");
    if (args.rows.length > MAX_RECONCILE_ROWS) return fail("BAD_REQUEST", `Upload at most ${MAX_RECONCILE_ROWS} medication rows at a time`);
    const [residents, ids] = await Promise.all([currentResidents(ctx, locationId), patientIds(ctx, locationId)]);
    const emar: EmarResident[] = await Promise.all(
      residents.map(async (l) => {
        const meds = await ctx.db.query("medications").withIndex("by_lead_and_active", (q) => q.eq("leadId", l._id).eq("isActive", true)).take(100);
        return { leadId: l._id, name: fullName(l), patientId: ids.get(l._id) ?? "", meds: meds.map((m) => ({ name: m.name, dose: m.dose })) };
      }),
    );
    const result = reconcile(args.rows, emar);
    const differences = result.residents.reduce((s, r) => s + r.notOnEmar.length + r.notAtPharmacy.length + r.doseDiffers.length, 0);
    await logSync(ctx, locationId, byName,
      `Checked the pharmacy medication list: ${differences} difference${differences === 1 ? "" : "s"}, ${result.unmatched.length} unmatched row${result.unmatched.length === 1 ? "" : "s"}`,
      `${locationId}:medlist:${new Date().toISOString()}`);
    return { ...result, differences };
  },
});
