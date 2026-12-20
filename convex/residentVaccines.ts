import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { isFeatureOn, requireFeature } from "./featureGuard.ts";
import { canRecordVaccines } from "./scanRoles.ts";
import { isStale } from "./scanInbox.ts";
import { markAwaitedFiled } from "./scanAlerts.ts";
import {
  MAX_DOSES_PER_SCAN, VACCINE_LABELS, VACCINE_TARGET, doseInputValidator, doseProblem, isTb, statusesFor, type DoseInput,
} from "./residentVaccineLogic.ts";

const MAX_RESIDENTS = 500;
const MAX_DOSES = 200;

const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};

const residentName = (l: Doc<"leads">) => `${l.firstName} ${l.lastName}`.trim();
/** Day in UTC, with a day of slack so a dose given today in any US time zone is accepted. */
const latestAllowedDay = () => new Date(Date.now() + 24 * 3600 * 1000).toISOString().slice(0, 10);

async function requireVaccineUser(ctx: QueryCtx | MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Not authenticated");
  if (!(await canRecordVaccines(ctx, user))) return fail("FORBIDDEN", "Only administrators, nursing, clinical and med techs can record vaccines");
  return user;
}

/** The resident, if the user may see their community; null otherwise. */
async function residentFor(ctx: QueryCtx | MutationCtx, user: Doc<"users">, leadId: Id<"leads">) {
  const lead = await ctx.db.get("leads", leadId);
  if (!lead?.locationId) return null;
  const allowed = await resolveLocation(ctx, user, lead.locationId);
  return allowed === lead.locationId ? { lead, locationId: lead.locationId } : null;
}

async function insertDoses(
  ctx: MutationCtx, user: Doc<"users">, lead: Doc<"leads">, locationId: Id<"locations">, doses: DoseInput[], extra: { scanId?: Id<"scan_inbox">; notes?: string },
) {
  if (doses.length === 0) return fail("BAD_REQUEST", "Add at least one vaccine or test");
  if (doses.length > MAX_DOSES_PER_SCAN) return fail("BAD_REQUEST", `Up to ${MAX_DOSES_PER_SCAN} at a time`);
  const today = latestAllowedDay();
  for (const d of doses) {
    const problem = doseProblem(d, today);
    if (problem) return fail("BAD_REQUEST", problem);
  }
  // Skip doses already on the record so re-scanning the same card doesn't double up
  const existing = await ctx.db.query("resident_vaccines").withIndex("by_lead", (q) => q.eq("leadId", lead._id)).take(MAX_DOSES);
  const have = new Set(existing.map((e) => `${e.vaccine}|${e.date}`));
  const now = new Date().toISOString();
  let added = 0;
  for (const d of doses) {
    const key = `${d.vaccine}|${d.date}`;
    if (have.has(key)) continue;
    have.add(key);
    await ctx.db.insert("resident_vaccines", {
      leadId: lead._id, locationId, vaccine: d.vaccine, date: d.date,
      result: isTb(d.vaccine) && !d.declined ? d.result : undefined,
      product: d.product?.trim().slice(0, 80) || undefined,
      declined: d.declined || undefined,
      notes: extra.notes, scanId: extra.scanId,
      addedBy: user._id, addedByName: user.name ?? "Staff", addedAt: now,
    });
    added++;
  }
  return added;
}

// ── Reading ───────────────────────────────────────────────────────────────────

/** A resident's full vaccine and TB history, newest first, with what's current. */
export const forResident = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await canRecordVaccines(ctx, user))) return null;
    const found = await residentFor(ctx, user, args.leadId);
    if (!found) return null;
    if (!(await isFeatureOn(ctx, found.locationId, "vaccines"))) return null;
    const rows = await ctx.db.query("resident_vaccines").withIndex("by_lead", (q) => q.eq("leadId", args.leadId)).take(MAX_DOSES);
    rows.sort((a, b) => b.date.localeCompare(a.date));
    const scanUrls = new Map<Id<"scan_inbox">, string | null>();
    for (const r of rows) {
      if (!r.scanId || scanUrls.has(r.scanId)) continue;
      const scan = await ctx.db.get("scan_inbox", r.scanId);
      scanUrls.set(r.scanId, scan ? await ctx.storage.getUrl(scan.storageId) : null);
    }
    return {
      doses: rows.map((r) => ({
        _id: r._id, vaccine: r.vaccine, label: VACCINE_LABELS[r.vaccine], date: r.date, result: r.result ?? null,
        product: r.product ?? null, declined: !!r.declined, notes: r.notes ?? null, addedByName: r.addedByName,
        scanUrl: r.scanId ? scanUrls.get(r.scanId) ?? null : null,
      })),
      // Status is worked out on the client against the viewer's own "today"
      raw: rows.map((r) => ({ vaccine: r.vaccine, date: r.date, result: r.result, declined: r.declined })),
    };
  },
});

/** Every current resident at a community with their doses, for the tracker. */
export const tracker = query({
  args: { locationId: v.optional(v.id("locations")), today: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await canRecordVaccines(ctx, user))) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return { locationId: null, residents: [] };
    if (!(await isFeatureOn(ctx, locationId, "vaccines"))) return { locationId: null, residents: [] };
    const leads = await ctx.db.query("leads").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(MAX_RESIDENTS * 2);
    const current = leads.filter((l) => l.stage === "moved_in" && !l.lostAt).slice(0, MAX_RESIDENTS);
    const doses = await Promise.all(current.map((l) =>
      ctx.db.query("resident_vaccines").withIndex("by_lead", (q) => q.eq("leadId", l._id)).take(MAX_DOSES)));
    return {
      locationId,
      residents: current
        .map((l, i) => ({
          _id: l._id, name: residentName(l), unit: l.unitNumber ?? null,
          statuses: statusesFor(doses[i], /^\d{4}-\d{2}-\d{2}$/.test(args.today) ? args.today : latestAllowedDay()),
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  },
});

// ── Writing ───────────────────────────────────────────────────────────────────

export const add = mutation({
  args: { leadId: v.id("leads"), doses: v.array(doseInputValidator), notes: v.optional(v.string()) },
  handler: async (ctx, args): Promise<{ added: number }> => {
    const user = await requireVaccineUser(ctx);
    const found = await residentFor(ctx, user, args.leadId);
    if (!found) return fail("NOT_FOUND", "Resident not found");
    await requireFeature(ctx, found.locationId, "vaccines");
    const added = await insertDoses(ctx, user, found.lead, found.locationId, args.doses, { notes: args.notes?.trim().slice(0, 500) || undefined });
    await logAction(ctx, {
      action: "vaccine.add", resourceType: "lead", resourceId: found.lead._id, resourceLabel: residentName(found.lead),
      description: `Added ${added} vaccine record${added === 1 ? "" : "s"} for ${residentName(found.lead)}`, leadId: found.lead._id,
    });
    return { added };
  },
});

export const remove = mutation({
  args: { id: v.id("resident_vaccines") },
  handler: async (ctx, args) => {
    const user = await requireVaccineUser(ctx);
    const row = await ctx.db.get("resident_vaccines", args.id);
    if (!row) return null;
    const found = await residentFor(ctx, user, row.leadId);
    if (!found) return fail("FORBIDDEN", "Not authorized for this community");
    await requireFeature(ctx, found.locationId, "vaccines");
    await ctx.db.delete("resident_vaccines", row._id);
    await logAction(ctx, {
      action: "vaccine.remove", resourceType: "lead", resourceId: row.leadId, resourceLabel: residentName(found.lead),
      description: `Removed ${VACCINE_LABELS[row.vaccine]} (${row.date}) from ${residentName(found.lead)}`, leadId: row.leadId,
    });
    return null;
  },
});

/** Saves every confirmed dose from a scanned vaccine card or TB result to the resident's record. */
export const recordFromScan = mutation({
  args: { id: v.id("scan_inbox"), leadId: v.id("leads"), doses: v.array(doseInputValidator) },
  handler: async (ctx, args): Promise<{ added: number; personName: string }> => {
    const user = await requireVaccineUser(ctx);
    const row = await ctx.db.get("scan_inbox", args.id);
    if (!row) return fail("NOT_FOUND", "That document is no longer in the inbox");
    const locationId = await resolveLocation(ctx, user, row.locationId);
    if (locationId !== row.locationId) return fail("FORBIDDEN", "That document is at another community");
    await requireFeature(ctx, row.locationId, "vaccines");
    if (row.status === "filed") return fail("CONFLICT", "Already recorded");
    if (row.status === "reading" && !isStale(row)) return fail("BAD_REQUEST", "Still reading this document. Try again in a moment.");
    const lead = await ctx.db.get("leads", args.leadId);
    if (!lead) return fail("NOT_FOUND", "Resident not found");
    if (lead.locationId !== row.locationId) return fail("BAD_REQUEST", "That resident is at a different community");

    const personName = residentName(lead);
    const added = await insertDoses(ctx, user, lead, row.locationId, args.doses, {
      scanId: row._id, notes: `From scanned ${row.source === "fax" ? "fax" : "record"} "${row.fileName}"`,
    });
    await ctx.db.patch("scan_inbox", row._id, {
      status: "filed", filedByName: user.name ?? "Staff", filedAt: new Date().toISOString(), filedTarget: VACCINE_TARGET,
      filedPersonName: personName, filedLeadId: lead._id,
    });
    await markAwaitedFiled(ctx, row._id, VACCINE_TARGET, { leadId: lead._id });
    await logAction(ctx, {
      action: "scan.file", resourceType: "document", resourceId: lead._id, resourceLabel: `${personName} · Vaccine record`,
      description: `Recorded ${added} vaccine${added === 1 ? "" : "s"} from scanned "${row.fileName}" for ${personName}`, leadId: lead._id,
    });
    return { added, personName };
  },
});
