import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";
import { fail } from "./maintenanceAccess.ts";
import { logAction } from "./auditLog.ts";
import { can } from "./permissionGuard.ts";
import { isFeatureOn, requireFeature } from "./featureGuard.ts";
import { cleanPatientId } from "./pharmacyLinkLogic.ts";
import { CODE_STATUS_SHORT } from "./codeStatusLogic.ts";
import { LIMITS, defaultTitle, outsideVisitTypeValidator, validateVisitTimes } from "./outsideVisitLogic.ts";
import { MAX_IMPORT_ROWS, matchResident, summaryFileName, type SummaryRow } from "./providerLinkLogic.ts";

const MAX_RESIDENTS = 500;
const MAX_MEDS = 60;
const MAX_EXISTING_VISITS = 200;

type Ctx = QueryCtx | MutationCtx;

async function providerUser(ctx: Ctx, requested: Id<"locations"> | undefined) {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Please sign in");
  if (!(await can(ctx, user, "provider_handoff", "edit"))) return fail("FORBIDDEN", "You don't have access to the provider connection");
  const locationId = await resolveLocation(ctx, user, requested);
  if (!locationId) return fail("FORBIDDEN", "You don't have access to that community");
  return { user, locationId, byName: user.name ?? user.email ?? "Staff" };
}

const fullName = (l: Doc<"leads">) => `${l.firstName} ${l.lastName}`.trim();
const clean = (s: string, max: number) => s.trim().slice(0, max) || undefined;

const currentResidents = (ctx: Ctx, locationId: Id<"locations">) =>
  ctx.db.query("leads").withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "moved_in")).take(MAX_RESIDENTS);

async function patientIds(ctx: Ctx, locationId: Id<"locations">) {
  const rows = await ctx.db.query("provider_patient_links").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(MAX_RESIDENTS * 2);
  return new Map(rows.map((r) => [r.leadId, r.externalId]));
}

async function logSync(ctx: MutationCtx, locationId: Id<"locations">, byName: string, message: string, resourceId: string) {
  await ctx.db.insert("integration_events", { locationId, system: "providers", kind: "sync", message, at: new Date().toISOString(), byName });
  await logAction(ctx, { action: "export", resourceType: "provider", resourceId, resourceLabel: "Provider hand-off", description: message });
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export const setup = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "provider_handoff", "edit"))) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return null;
    const [location, residents, ids, integration, visitsOn] = await Promise.all([
      ctx.db.get("locations", locationId),
      currentResidents(ctx, locationId),
      patientIds(ctx, locationId),
      ctx.db.query("integrations").withIndex("by_location_and_system", (q) => q.eq("locationId", locationId).eq("system", "providers")).first(),
      isFeatureOn(ctx, locationId, "outside_appointments"),
    ]);
    return {
      locationId,
      locationName: location?.name ?? "Community",
      vendorName: integration?.vendorName ?? null,
      connectionOff: integration ? !integration.enabled : false,
      visitsOn,
      residents: residents
        .map((l) => ({ leadId: l._id, name: fullName(l), unitNumber: l.unitNumber ?? null, externalId: ids.get(l._id) ?? "" }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  },
});

/** Link a resident to their patient record in the provider's system. Empty removes the link. */
export const setPatientId = mutation({
  args: { locationId: v.optional(v.id("locations")), leadId: v.id("leads"), externalId: v.string() },
  handler: async (ctx, args) => {
    const { locationId, byName } = await providerUser(ctx, args.locationId);
    const lead = await ctx.db.get("leads", args.leadId);
    if (!lead || lead.locationId !== locationId) return fail("NOT_FOUND", "Resident not found at this community");
    const cleaned = cleanPatientId(args.externalId);
    if (!cleaned.ok) return fail("BAD_REQUEST", cleaned.message);
    const existing = await ctx.db.query("provider_patient_links").withIndex("by_lead", (q) => q.eq("leadId", args.leadId)).first();
    if ((existing?.externalId ?? "") === cleaned.value) return null;
    const now = new Date().toISOString();
    if (!cleaned.value) {
      if (existing) await ctx.db.delete("provider_patient_links", existing._id);
    } else if (existing) {
      await ctx.db.patch("provider_patient_links", existing._id, { externalId: cleaned.value, locationId, updatedAt: now, updatedByName: byName });
    } else {
      await ctx.db.insert("provider_patient_links", { locationId, leadId: args.leadId, externalId: cleaned.value, updatedAt: now, updatedByName: byName });
    }
    await logAction(ctx, {
      action: "update", resourceType: "provider", resourceId: args.leadId, resourceLabel: fullName(lead), leadId: args.leadId,
      before: { patientId: existing?.externalId ?? null }, after: { patientId: cleaned.value || null },
      description: cleaned.value ? `Linked to provider patient ${cleaned.value}` : "Removed provider patient link",
    });
    return null;
  },
});

/**
 * Resident summary sheet for a provider: who they are, code status, allergies, diagnoses,
 * active meds, insurance and contacts. A mutation so every hand-off of health data is logged.
 */
export const exportSummary = mutation({
  args: { locationId: v.optional(v.id("locations")), leadIds: v.optional(v.array(v.id("leads"))) },
  handler: async (ctx, args) => {
    const { locationId, byName } = await providerUser(ctx, args.locationId);
    if (args.leadIds && args.leadIds.length === 0) return fail("BAD_REQUEST", "Pick at least one resident");
    if (args.leadIds && args.leadIds.length > MAX_RESIDENTS) return fail("BAD_REQUEST", "Too many residents");
    const [location, ids, all] = await Promise.all([ctx.db.get("locations", locationId), patientIds(ctx, locationId), currentResidents(ctx, locationId)]);
    const wanted = args.leadIds ? new Set<Id<"leads">>(args.leadIds) : null;
    const residents = all.filter((l) => !wanted || wanted.has(l._id)).sort((a, b) => fullName(a).localeCompare(fullName(b)));

    const rows: SummaryRow[] = [];
    let missingIds = 0;
    for (const l of residents) {
      const meds = await ctx.db.query("medications").withIndex("by_lead_and_active", (q) => q.eq("leadId", l._id).eq("isActive", true)).take(MAX_MEDS);
      const patientId = ids.get(l._id) ?? "";
      if (!patientId) missingIds++;
      rows.push({
        "Provider Patient ID": patientId,
        Resident: fullName(l),
        "Preferred Name": l.preferredName ?? "",
        "Date of Birth": l.dateOfBirth ?? "",
        Unit: l.unitNumber ?? "",
        "Care Level": l.careLevel ?? "",
        "Move-in Date": l.moveInDate ?? "",
        "Code Status": CODE_STATUS_SHORT[l.advanceDirective ?? "unknown"],
        Allergies: l.allergies ?? "",
        Diagnoses: l.diagnoses ?? "",
        "Active Medications": meds.map((m) => [m.name, m.dose, m.frequency].filter(Boolean).join(" ")).join("; "),
        "Primary Physician": l.primaryPhysician ?? "",
        "Home Health": l.homeHealthAgency ?? "",
        Hospice: l.hospiceAgency ?? "",
        "Preferred Hospital": l.hospitalPreference ?? "",
        "Mobility Aids": l.mobilityAids ?? "",
        Diet: l.dietaryRestrictions ?? "",
        "Primary Insurance": l.insurancePrimary ?? "",
        "Primary Insurance ID": l.insurancePrimaryId ?? "",
        Medicare: l.medicareNumber ?? "",
        Medicaid: l.medicaidNumber ?? "",
        POA: l.poaName ?? "",
        "POA Phone": l.poaPhone ?? "",
      });
    }
    const now = new Date().toISOString();
    if (rows.length > 0) {
      await logSync(ctx, locationId, byName, `Downloaded the resident summary for ${plural(rows.length, "resident")}`, `${locationId}:summary:${now}`);
    }
    return { rows, count: rows.length, missingIds, fileName: summaryFileName(location?.name ?? "Community", now) };
  },
});

const scheduleRowValidator = v.object({
  record: v.number(),
  patientId: v.string(),
  name: v.string(),
  startTime: v.optional(v.string()),
  endTime: v.optional(v.string()),
  problem: v.optional(v.string()),
  providerName: v.string(),
  type: outsideVisitTypeValidator,
  reason: v.string(),
  location: v.string(),
});

export type ImportStatus = "new" | "duplicate" | "unmatched" | "past" | "invalid";

/**
 * Check a provider's appointment schedule (parsed in the browser) against current residents and
 * their booked visits. With commit, books the new ones as outside visits; otherwise only previews.
 */
export const importSchedule = mutation({
  args: { locationId: v.optional(v.id("locations")), rows: v.array(scheduleRowValidator), commit: v.boolean() },
  handler: async (ctx, args) => {
    const { user, locationId, byName } = await providerUser(ctx, args.locationId);
    await requireFeature(ctx, locationId, "outside_appointments");
    if (args.rows.length === 0) return fail("BAD_REQUEST", "The file has no appointment rows");
    if (args.rows.length > MAX_IMPORT_ROWS) return fail("BAD_REQUEST", `Upload at most ${MAX_IMPORT_ROWS} appointments at a time`);

    const [leads, ids] = await Promise.all([currentResidents(ctx, locationId), patientIds(ctx, locationId)]);
    const residents = leads.map((l) => ({ leadId: l._id, name: fullName(l), patientId: ids.get(l._id) ?? "", lead: l }));
    const booked = new Map<Id<"leads">, Set<string>>();
    const bookedFor = async (leadId: Id<"leads">) => {
      const have = booked.get(leadId);
      if (have) return have;
      const appts = await ctx.db.query("appointments").withIndex("by_lead", (q) => q.eq("leadId", leadId)).order("desc").take(MAX_EXISTING_VISITS);
      const set = new Set(appts.filter((a) => a.status !== "cancelled").map((a) => new Date(a.startTime).toISOString()));
      booked.set(leadId, set);
      return set;
    };

    const nowIso = new Date().toISOString();
    const out: { record: number; status: ImportStatus; residentName: string | null; startTime: string | null; providerName: string; message: string }[] = [];
    let created = 0;
    for (const row of args.rows) {
      const base = { record: row.record, providerName: row.providerName, startTime: row.startTime ?? null };
      const res = matchResident(row, residents);
      if (!res) {
        out.push({ ...base, status: "unmatched", residentName: null, message: `${row.name || row.patientId || "No name"} isn't a current resident` });
        continue;
      }
      const problem = row.problem ?? (row.startTime && row.endTime ? validateVisitTimes(row.startTime, row.endTime) : "No appointment date or time");
      if (problem || !row.startTime || !row.endTime) {
        out.push({ ...base, status: "invalid", residentName: res.name, message: problem ?? "No appointment date or time" });
        continue;
      }
      const start = new Date(row.startTime).toISOString();
      const end = new Date(row.endTime).toISOString();
      if (start < nowIso) {
        out.push({ ...base, status: "past", residentName: res.name, message: "Already happened" });
        continue;
      }
      const have = await bookedFor(res.leadId);
      if (have.has(start)) {
        out.push({ ...base, status: "duplicate", residentName: res.name, message: "Already booked at this time" });
        continue;
      }
      have.add(start); // a repeated row in the same file counts as a duplicate
      out.push({ ...base, status: "new", residentName: res.name, message: "Will be added" });
      if (!args.commit) continue;

      const providerName = clean(row.providerName, LIMITS.text);
      await ctx.db.insert("appointments", {
        leadId: res.leadId, locationId, title: defaultTitle(row.type, providerName), type: row.type, providerName,
        location: clean(row.location, LIMITS.text * 2), reason: clean(row.reason, LIMITS.text * 2),
        notes: "Imported from the provider's schedule", startTime: start, endTime: end, status: "scheduled", createdBy: user._id,
      });
      created++;
    }

    if (args.commit && created > 0) {
      await logSync(ctx, locationId, byName, `Imported ${plural(created, "appointment")} from the provider schedule`, `${locationId}:schedule:${nowIso}`);
    }
    const count = (s: ImportStatus) => out.filter((r) => r.status === s).length;
    return {
      rows: out,
      created,
      counts: { new: count("new"), duplicate: count("duplicate"), unmatched: count("unmatched"), past: count("past"), invalid: count("invalid") },
    };
  },
});
