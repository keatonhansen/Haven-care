import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";
import { can } from "./permissionGuard.ts";
import { fail, isDay, latestLoggableDay } from "./maintenanceAccess.ts";
import { logAction } from "./auditLog.ts";
import {
  DESTRUCTION_REASONS, destructionMissing, secondWitnessMissing, labelOf, methodValidator, monthOf, monthsBack, reasonValidator, wasteKindValidator,
} from "./medWasteLogic.ts";

// Uses the Medication Oversight area: edit records destructions and pickups, manage signs the audit.
const AREA = "med_oversight" as const;
const RECENT = 100;
const AUDIT_MONTHS = 6;
/** Titles that count as a licensed witness for controlled substances. */
const LICENSED = /\b(rn|lpn|pharm\.?d|pharmacist|np|md|do)\b/i;
const clip = (s: string | undefined, max = 500) => (s?.trim() ? s.trim().slice(0, max) : undefined);

async function scope(ctx: QueryCtx | MutationCtx, requested: Id<"locations"> | undefined) {
  const user = await getCurrentUser(ctx);
  if (!user) return null;
  return { user, locationId: await resolveLocation(ctx, user, requested) };
}

async function writer(ctx: MutationCtx, requested: Id<"locations"> | undefined, need: "edit" | "manage") {
  const s = await scope(ctx, requested);
  if (!s) return fail("UNAUTHENTICATED", "Please sign in");
  if (!(await can(ctx, s.user, AREA, need))) {
    fail("FORBIDDEN", need === "manage" ? "Only nursing leadership can sign the monthly audit" : "Only med-passing staff can record medication destruction");
  }
  if (!s.locationId) return fail("FORBIDDEN", "Pick a community you have access to");
  return { user: s.user, locationId: s.locationId };
}

function checkDay(date: string, label: string) {
  if (!isDay(date) || date > latestLoggableDay()) fail("BAD_REQUEST", `Enter the ${label} (not in the future)`);
}

export const overview = query({
  args: { locationId: v.optional(v.id("locations")), today: v.string() },
  handler: async (ctx, args) => {
    const s = await scope(ctx, args.locationId);
    if (!s) return null;
    const [canEdit, canAudit] = await Promise.all([can(ctx, s.user, AREA, "edit"), can(ctx, s.user, AREA, "manage")]);
    if (!canEdit || !s.locationId) return { locationId: s.locationId, canEdit, canAudit, destructions: [], pickups: [], months: [] };
    const locationId = s.locationId;
    const months = monthsBack(args.today, AUDIT_MONTHS);
    const oldest = `${months[months.length - 1]}-01`;
    const [destructions, pickups, audits] = await Promise.all([
      ctx.db.query("med_destructions").withIndex("by_location_and_date", (q) => q.eq("locationId", locationId)).order("desc").take(RECENT),
      ctx.db.query("medical_waste_pickups").withIndex("by_location_and_date", (q) => q.eq("locationId", locationId)).order("desc").take(50),
      ctx.db.query("med_waste_audits").withIndex("by_location_and_month", (q) => q.eq("locationId", locationId).gte("month", months[months.length - 1])).take(AUDIT_MONTHS * 2),
    ]);
    const manifestUrls = await Promise.all(pickups.map((p) => (p.manifestStorageId ? ctx.storage.getUrl(p.manifestStorageId) : null)));
    const counts = new Map<string, number>();
    for (const d of destructions) if (d.destroyedOn >= oldest) counts.set(monthOf(d.destroyedOn), (counts.get(monthOf(d.destroyedOn)) ?? 0) + 1);
    return {
      locationId, canEdit, canAudit,
      destructions: destructions.map((d) => ({
        _id: d._id, destroyedOn: d.destroyedOn, medName: d.medName, quantity: d.quantity, residentName: d.residentName ?? null,
        isControlled: d.isControlled, reason: labelOf(DESTRUCTION_REASONS, d.reason), method: d.method,
        destroyedByName: d.destroyedByName, witnessName: d.witnessName, witnessTitle: d.witnessTitle ?? null,
        secondWitnessName: d.secondWitnessName ?? null, secondWitnessTitle: d.secondWitnessTitle ?? null, rxNumber: d.rxNumber ?? null,
      })),
      pickups: pickups.map((p, i) => ({
        _id: p._id, kind: p.kind, pickupDate: p.pickupDate, hauler: p.hauler, manifestNumber: p.manifestNumber ?? null,
        containers: p.containers, weightLbs: p.weightLbs ?? null, manifestUrl: manifestUrls[i], recordedByName: p.recordedByName,
      })),
      // The current month can't be audited until it's over
      months: months.map((m) => {
        const audit = audits.find((a) => a.month === m);
        return {
          month: m, entries: counts.get(m) ?? 0, current: m === monthOf(args.today),
          audit: audit ? { auditedOn: audit.auditedOn, auditorName: audit.auditorName, secondAuditorName: audit.secondAuditorName, allComplete: audit.allComplete, storageSecure: audit.storageSecure, findings: audit.findings ?? null } : null,
        };
      }),
    };
  },
});

export const recordDestruction = mutation({
  args: {
    locationId: v.optional(v.id("locations")),
    leadId: v.optional(v.id("leads")),
    medicationId: v.optional(v.id("medications")),
    medName: v.string(),
    quantity: v.string(),
    rxNumber: v.optional(v.string()),
    isControlled: v.boolean(),
    reason: reasonValidator,
    method: methodValidator,
    destroyedOn: v.string(),
    witnessName: v.string(),
    witnessTitle: v.optional(v.string()),
    secondWitnessName: v.optional(v.string()),
    secondWitnessTitle: v.optional(v.string()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    let lead: Doc<"leads"> | null = null;
    if (args.leadId) lead = await ctx.db.get("leads", args.leadId);
    if (args.leadId && !lead) fail("NOT_FOUND", "Resident not found");
    // A resident's medication belongs to their community
    const { user, locationId } = await writer(ctx, lead?.locationId ?? args.locationId, "edit");
    if (lead && lead.locationId !== locationId) fail("FORBIDDEN", "That resident is at another community");
    if (args.medicationId) {
      const med = await ctx.db.get("medications", args.medicationId);
      if (!med || med.leadId !== args.leadId) fail("BAD_REQUEST", "That medication isn't on this resident's chart");
    }
    checkDay(args.destroyedOn, "destruction date");
    const destroyedByName = user.name ?? "Staff";
    const missing = [
      ...destructionMissing({ ...args, destroyedByName, witnessIsLicensed: LICENSED.test(args.witnessTitle ?? "") }),
      ...secondWitnessMissing({ ...args, destroyedByName }),
    ];
    if (missing.length) fail("BAD_REQUEST", `Still needed: ${missing.join(", ")}`);
    const id = await ctx.db.insert("med_destructions", {
      locationId, leadId: args.leadId, residentName: lead ? `${lead.firstName} ${lead.lastName}` : undefined,
      medicationId: args.medicationId, medName: args.medName.trim().slice(0, 200), quantity: args.quantity.trim().slice(0, 100),
      rxNumber: clip(args.rxNumber, 60), isControlled: args.isControlled, reason: args.reason, method: args.method,
      destroyedOn: args.destroyedOn, destroyedById: user._id, destroyedByName,
      witnessName: args.witnessName.trim().slice(0, 120), witnessTitle: clip(args.witnessTitle, 60),
      secondWitnessName: clip(args.secondWitnessName, 120), secondWitnessTitle: clip(args.secondWitnessTitle, 60), notes: clip(args.notes),
      recordedAt: new Date().toISOString(),
    });
    await logAction(ctx, {
      action: "create", resourceType: "med_destruction", resourceId: id, resourceLabel: args.medName, leadId: args.leadId,
      description: `Destroyed ${args.quantity} ${args.medName}${args.isControlled ? " (controlled)" : ""}, witnessed by ${args.witnessName} and ${args.secondWitnessName?.trim()}`,
    });
    return id;
  },
});

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await writer(ctx, undefined, "edit");
    return await ctx.storage.generateUploadUrl();
  },
});

export const recordPickup = mutation({
  args: {
    locationId: v.optional(v.id("locations")),
    kind: wasteKindValidator,
    pickupDate: v.string(),
    hauler: v.string(),
    manifestNumber: v.optional(v.string()),
    containers: v.number(),
    weightLbs: v.optional(v.number()),
    manifestStorageId: v.optional(v.id("_storage")),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user, locationId } = await writer(ctx, args.locationId, "edit");
    checkDay(args.pickupDate, "pickup date");
    const hauler = clip(args.hauler, 120);
    if (!hauler) fail("BAD_REQUEST", "Name the waste hauler");
    if (!Number.isInteger(args.containers) || args.containers < 1 || args.containers > 500) fail("BAD_REQUEST", "Enter how many containers went out");
    if (args.weightLbs !== undefined && (!Number.isFinite(args.weightLbs) || args.weightLbs < 0 || args.weightLbs > 100_000)) fail("BAD_REQUEST", "Enter a valid weight");
    return await ctx.db.insert("medical_waste_pickups", {
      locationId, kind: args.kind, pickupDate: args.pickupDate, hauler: hauler!, manifestNumber: clip(args.manifestNumber, 60),
      containers: args.containers, weightLbs: args.weightLbs, manifestStorageId: args.manifestStorageId, notes: clip(args.notes),
      recordedById: user._id, recordedByName: user.name ?? "Staff", recordedAt: new Date().toISOString(),
    });
  },
});

/** The monthly two-person audit of last month's destruction log. */
export const recordAudit = mutation({
  args: {
    locationId: v.optional(v.id("locations")),
    month: v.string(),
    auditedOn: v.string(),
    secondAuditorName: v.string(),
    allComplete: v.boolean(),
    storageSecure: v.boolean(),
    findings: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user, locationId } = await writer(ctx, args.locationId, "manage");
    if (!/^\d{4}-\d{2}$/.test(args.month)) fail("BAD_REQUEST", "Invalid month");
    checkDay(args.auditedOn, "audit date");
    if (args.month >= monthOf(args.auditedOn)) fail("BAD_REQUEST", "Audit a month after it ends");
    const second = clip(args.secondAuditorName, 120);
    if (!second) fail("BAD_REQUEST", "Name the second person on the audit");
    if (second!.toLowerCase() === (user.name ?? "").trim().toLowerCase()) fail("BAD_REQUEST", "The second auditor must be someone else");
    const findings = clip(args.findings, 1000);
    if ((!args.allComplete || !args.storageSecure) && !findings) fail("BAD_REQUEST", "Describe what was wrong and how it was fixed");
    const existing = await ctx.db.query("med_waste_audits").withIndex("by_location_and_month", (q) => q.eq("locationId", locationId).eq("month", args.month)).first();
    if (existing) fail("CONFLICT", "That month has already been audited");
    const start = `${args.month}-01`;
    const end = `${args.month}-31`;
    const entries = await ctx.db.query("med_destructions")
      .withIndex("by_location_and_date", (q) => q.eq("locationId", locationId).gte("destroyedOn", start).lte("destroyedOn", end))
      .take(1000);
    const id = await ctx.db.insert("med_waste_audits", {
      locationId, month: args.month, auditedOn: args.auditedOn, entriesReviewed: entries.length,
      allComplete: args.allComplete, storageSecure: args.storageSecure, findings,
      auditorId: user._id, auditorName: user.name ?? "Staff", secondAuditorName: second!, recordedAt: new Date().toISOString(),
    });
    await logAction(ctx, {
      action: "create", resourceType: "med_waste_audit", resourceId: id, resourceLabel: args.month,
      description: `Signed ${args.month} destruction audit (${entries.length} entries) with ${second}`,
    });
    return id;
  },
});
