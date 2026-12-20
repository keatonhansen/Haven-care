import { ConvexError, v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, resolveLocation } from "./locationScope";
import { logAction } from "./auditLog";
import {
  infectionPersonTypeValidator, infectionTypeValidator, isolationTypeValidator,
} from "./infectionControlValidators";
import {
  INFECTION_LABELS, OUTBREAK_WINDOW_DAYS, addDays, detectOutbreaks, isDay, isMonth, monthRange,
  monthlySummary, validateCase, validateResolve,
} from "./infectionControlLogic";

import { can } from "./permissionGuard";

const MAX_ACTIVE = 300;
const MAX_MONTH = 1000;
const MAX_CENSUS = 1000;

function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

function checkDay(day: string) {
  if (!isDay(day)) fail("BAD_REQUEST", "Invalid date");
}

async function requireStaff(ctx: QueryCtx | MutationCtx, requested?: Id<"locations">) {
  const user = await getCurrentUser(ctx);
  if (!user) fail("UNAUTHENTICATED", "Please sign in");
  // Staff who chart care can log and view infections
  if (!(await can(ctx, user, "infection_control", "edit"))) fail("FORBIDDEN", "The infection log is for clinical staff and administrators");
  const locationId = await resolveLocation(ctx, user, requested);
  if (!locationId) fail("BAD_REQUEST", "Choose a community");
  return { user, locationId };
}

async function requireCase(ctx: MutationCtx, caseId: Id<"infection_cases">) {
  const row = await ctx.db.get("infection_cases", caseId);
  if (!row) fail("NOT_FOUND", "Infection case not found");
  const { user } = await requireStaff(ctx, row.locationId);
  return { row, user };
}

/** Viewers can read the log; returns null instead of throwing so pages can show a message. */
async function viewerLocation(ctx: QueryCtx, requested?: Id<"locations">) {
  const user = await getCurrentUser(ctx);
  if (!user || !(await can(ctx, user, "infection_control", "edit"))) return null;
  const locationId = await resolveLocation(ctx, user, requested);
  return locationId ? { user, locationId } : null;
}

const trimOrUndefined = (s: string | undefined) => (s?.trim() ? s.trim() : undefined);

// ─── Queries ─────────────────────────────────────────────────────────────────

/** Open cases plus any outbreak warnings for the last week. */
export const overview = query({
  args: { locationId: v.optional(v.id("locations")), today: v.string() },
  handler: async (ctx, args) => {
    checkDay(args.today);
    const scope = await viewerLocation(ctx, args.locationId);
    if (!scope) return null;
    const { locationId } = scope;
    const [active, recent] = await Promise.all([
      ctx.db.query("infection_cases")
        .withIndex("by_location_and_status", (q) => q.eq("locationId", locationId).eq("status", "active"))
        .take(MAX_ACTIVE),
      ctx.db.query("infection_cases")
        .withIndex("by_location_and_onset", (q) =>
          q.eq("locationId", locationId).gte("onsetDate", addDays(args.today, -(OUTBREAK_WINDOW_DAYS - 1))).lte("onsetDate", args.today))
        .take(MAX_MONTH),
    ]);
    active.sort((a, b) => b.onsetDate.localeCompare(a.onsetDate));
    return {
      locationId,
      active,
      outbreaks: detectOutbreaks(recent, args.today),
      isolatedCount: active.filter((c) => c.isolation).length,
      antibioticCount: active.filter((c) => !!c.antibiotic).length,
    };
  },
});

/** Every case, newest onset first. */
export const history = query({
  args: { locationId: v.optional(v.id("locations")), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const scope = await viewerLocation(ctx, args.locationId);
    if (!scope) return { page: [], isDone: true, continueCursor: "" };
    return await ctx.db.query("infection_cases")
      .withIndex("by_location_and_onset", (q) => q.eq("locationId", scope.locationId))
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

/** Monthly totals for the quality assurance committee and surveyors. */
export const monthly = query({
  args: { locationId: v.optional(v.id("locations")), month: v.string() },
  handler: async (ctx, args) => {
    if (!isMonth(args.month)) fail("BAD_REQUEST", "Invalid month");
    const scope = await viewerLocation(ctx, args.locationId);
    if (!scope) return null;
    const { locationId } = scope;
    const { start, endExclusive } = monthRange(args.month);
    const [cases, residents, location] = await Promise.all([
      ctx.db.query("infection_cases")
        .withIndex("by_location_and_onset", (q) => q.eq("locationId", locationId).gte("onsetDate", start).lt("onsetDate", endExclusive))
        .take(MAX_MONTH),
      ctx.db.query("leads")
        .withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "moved_in"))
        .take(MAX_CENSUS),
      ctx.db.get("locations", locationId),
    ]);
    cases.sort((a, b) => a.onsetDate.localeCompare(b.onsetDate));
    return {
      locationName: location?.name ?? "",
      census: residents.length,
      summary: monthlySummary(cases, residents.length),
      cases,
    };
  },
});

/** Current residents of the community, for the case form. */
export const residentOptions = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const scope = await viewerLocation(ctx, args.locationId);
    if (!scope) return [];
    const residents = await ctx.db.query("leads")
      .withIndex("by_location_and_stage", (q) => q.eq("locationId", scope.locationId).eq("stage", "moved_in"))
      .take(MAX_CENSUS);
    return residents
      .map((r) => ({ _id: r._id, name: `${r.firstName} ${r.lastName}`.trim(), unitNumber: r.unitNumber }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

// ─── Mutations ───────────────────────────────────────────────────────────────

const caseFields = {
  infectionType: infectionTypeValidator,
  onsetDate: v.string(),
  symptoms: v.string(),
  cultureResult: v.optional(v.string()),
  antibiotic: v.optional(v.string()),
  antibioticStart: v.optional(v.string()),
  antibioticEnd: v.optional(v.string()),
  isolation: v.boolean(),
  isolationType: v.optional(isolationTypeValidator),
  physicianNotified: v.boolean(),
  familyNotified: v.boolean(),
  hospitalized: v.optional(v.boolean()),
  notes: v.optional(v.string()),
};

type CaseFields = {
  infectionType: Doc<"infection_cases">["infectionType"];
  onsetDate: string;
  symptoms: string;
  cultureResult?: string;
  antibiotic?: string;
  antibioticStart?: string;
  antibioticEnd?: string;
  isolation: boolean;
  isolationType?: Doc<"infection_cases">["isolationType"];
  physicianNotified: boolean;
  familyNotified: boolean;
  hospitalized?: boolean;
  notes?: string;
};

/** Validates and normalizes the shared case fields. */
function cleanFields(f: CaseFields, personName: string, today: string) {
  checkDay(today);
  const problem = validateCase({ ...f, personName }, today);
  if (problem) fail("BAD_REQUEST", problem);
  const antibiotic = trimOrUndefined(f.antibiotic);
  return {
    infectionType: f.infectionType,
    onsetDate: f.onsetDate,
    symptoms: f.symptoms.trim(),
    cultureResult: trimOrUndefined(f.cultureResult),
    antibiotic,
    antibioticStart: antibiotic ? f.antibioticStart || undefined : undefined,
    antibioticEnd: antibiotic ? f.antibioticEnd || undefined : undefined,
    isolation: f.isolation,
    isolationType: f.isolation ? f.isolationType : undefined,
    physicianNotified: f.physicianNotified,
    familyNotified: f.familyNotified,
    hospitalized: f.hospitalized ?? false,
    notes: trimOrUndefined(f.notes),
  };
}

const describe = (row: { personName: string; infectionType: Doc<"infection_cases">["infectionType"] }) =>
  `${INFECTION_LABELS[row.infectionType]} – ${row.personName}`;

export const create = mutation({
  args: {
    ...caseFields,
    locationId: v.optional(v.id("locations")),
    personType: infectionPersonTypeValidator,
    leadId: v.optional(v.id("leads")),
    staffName: v.optional(v.string()),
    today: v.string(),
  },
  handler: async (ctx, args) => {
    const { user, locationId } = await requireStaff(ctx, args.locationId);
    let personName = "";
    let unitNumber: string | undefined;
    let leadId: Id<"leads"> | undefined;
    if (args.personType === "resident") {
      if (!args.leadId) fail("BAD_REQUEST", "Choose a resident");
      const lead = await ctx.db.get("leads", args.leadId);
      if (!lead || lead.locationId !== locationId) fail("BAD_REQUEST", "That resident isn't at this community");
      personName = `${lead.firstName} ${lead.lastName}`.trim();
      unitNumber = lead.unitNumber;
      leadId = lead._id;
    } else {
      personName = args.staffName?.trim() ?? "";
    }
    const fields = cleanFields(args, personName, args.today);
    const id = await ctx.db.insert("infection_cases", {
      ...fields,
      locationId,
      personType: args.personType,
      leadId,
      personName,
      unitNumber,
      status: "active",
      reportedById: user._id,
      reportedByName: user.name ?? "Staff",
    });
    await logAction(ctx, {
      action: "create", resourceType: "infection_case", resourceId: id, resourceLabel: describe({ personName, infectionType: args.infectionType }),
      description: `Logged ${INFECTION_LABELS[args.infectionType]} case for ${personName}`, leadId,
    });
    return id;
  },
});

export const update = mutation({
  args: { ...caseFields, caseId: v.id("infection_cases"), staffName: v.optional(v.string()), today: v.string() },
  handler: async (ctx, args) => {
    const { row } = await requireCase(ctx, args.caseId);
    const personName = row.personType === "staff" ? args.staffName?.trim() ?? "" : row.personName;
    const fields = cleanFields(args, personName, args.today);
    if (row.resolvedDate && row.resolvedDate < fields.onsetDate) fail("BAD_REQUEST", "Onset date is after the resolved date");
    await ctx.db.patch("infection_cases", row._id, { ...fields, personName });
    await logAction(ctx, {
      action: "update", resourceType: "infection_case", resourceId: row._id, resourceLabel: describe(row),
      before: { infectionType: row.infectionType, onsetDate: row.onsetDate, antibiotic: row.antibiotic, isolation: row.isolation },
      after: { infectionType: fields.infectionType, onsetDate: fields.onsetDate, antibiotic: fields.antibiotic, isolation: fields.isolation },
      description: `Updated infection case for ${personName}`, leadId: row.leadId,
    });
    return null;
  },
});

export const resolve = mutation({
  args: { caseId: v.id("infection_cases"), resolvedDate: v.string(), today: v.string() },
  handler: async (ctx, args) => {
    checkDay(args.today);
    const { row } = await requireCase(ctx, args.caseId);
    if (row.status === "resolved") fail("CONFLICT", "This case is already resolved");
    const problem = validateResolve(row.onsetDate, args.resolvedDate, args.today);
    if (problem) fail("BAD_REQUEST", problem);
    // Isolation ends when the infection resolves
    await ctx.db.patch("infection_cases", row._id, { status: "resolved", resolvedDate: args.resolvedDate, isolation: false, isolationType: undefined });
    await logAction(ctx, {
      action: "update", resourceType: "infection_case", resourceId: row._id, resourceLabel: describe(row),
      description: `Resolved infection case for ${row.personName}`, leadId: row.leadId,
    });
    return null;
  },
});

export const reopen = mutation({
  args: { caseId: v.id("infection_cases") },
  handler: async (ctx, args) => {
    const { row } = await requireCase(ctx, args.caseId);
    if (row.status === "active") fail("CONFLICT", "This case is already open");
    await ctx.db.patch("infection_cases", row._id, { status: "active", resolvedDate: undefined });
    await logAction(ctx, {
      action: "update", resourceType: "infection_case", resourceId: row._id, resourceLabel: describe(row),
      description: `Reopened infection case for ${row.personName}`, leadId: row.leadId,
    });
    return null;
  },
});

export const remove = mutation({
  args: { caseId: v.id("infection_cases") },
  handler: async (ctx, args) => {
    const { row, user } = await requireCase(ctx, args.caseId);
    // Only nurses and leadership can delete a case (mistaken entries)
    if (!(await can(ctx, user, "infection_control", "manage"))) fail("FORBIDDEN", "Only nurses and administrators can delete a case");
    await ctx.db.delete("infection_cases", row._id);
    await logAction(ctx, {
      action: "delete", resourceType: "infection_case", resourceId: row._id, resourceLabel: describe(row),
      before: { infectionType: row.infectionType, onsetDate: row.onsetDate, personName: row.personName },
      description: `Deleted infection case for ${row.personName}`, leadId: row.leadId,
    });
    return null;
  },
});
