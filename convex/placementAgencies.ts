import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { fail, isDay, requireUser } from "./maintenanceAccess.ts";
import { canAccessLocation, getCurrentUser, isCorporate, resolveLocation } from "./locationScope.ts";
import { can, requireLevel } from "./permissionGuard.ts";
import { isFeatureOn, requireFeature } from "./featureGuard.ts";
import { logAction } from "./auditLog.ts";
import {
  agencyProblem, agencyStats, cleanFee, feeOwed, feeTermsLabel, feeTypeValidator, isMoveIn, NAME_MAX, TEXT_MAX,
} from "./placementAgenciesLogic.ts";

type Ctx = QueryCtx | MutationCtx;

// Referrals per agency are read through an index; a cap keeps one busy agency from blowing the read budget
const REFERRAL_CAP = 1000;
const AGENCY_CAP = 300;

/** Agencies a community can use: its own plus the company-wide ones. */
async function agenciesFor(ctx: Ctx, locationId: Id<"locations">) {
  const own = await ctx.db.query("placement_agencies").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(AGENCY_CAP);
  const shared = await ctx.db.query("placement_agencies").withIndex("by_location", (q) => q.eq("locationId", undefined)).take(AGENCY_CAP);
  return [...own, ...shared].sort((a, b) => a.name.localeCompare(b.name));
}

/** An agency can be used for a community when it belongs to it or is shared. */
const usableAt = (agency: Doc<"placement_agencies">, locationId: Id<"locations"> | undefined) =>
  agency.locationId === undefined || agency.locationId === locationId;

async function referralsAt(ctx: Ctx, agencyId: Id<"placement_agencies">, locationId: Id<"locations"> | undefined) {
  const leads = await ctx.db.query("leads").withIndex("by_agency", (q) => q.eq("agencyId", agencyId)).take(REFERRAL_CAP);
  return locationId ? leads.filter((l) => l.locationId === locationId) : leads;
}

/** The community a page shows, when the person can see agencies there and the section is on. */
async function viewableLocation(ctx: Ctx, user: Doc<"users">, requested: Id<"locations"> | undefined) {
  if (!(await can(ctx, user, "placement_agencies", "view"))) return null;
  const locationId = await resolveLocation(ctx, user, requested);
  if (!locationId || !(await isFeatureOn(ctx, locationId, "placement_agencies"))) return null;
  return locationId;
}

/** Managers may change an agency only within their reach: corporate anything, others their own community's. */
function requireAgencyReach(user: Doc<"users">, agency: Doc<"placement_agencies">) {
  if (agency.locationId === undefined ? !isCorporate(user) : !canAccessLocation(user, agency.locationId)) {
    fail("FORBIDDEN", agency.locationId === undefined ? "Only corporate can change company-wide agencies" : "That agency belongs to another community");
  }
}

async function requireManager(ctx: MutationCtx) {
  const user = await requireUser(ctx);
  await requireLevel(ctx, user, "placement_agencies", "manage", "You don't have permission to manage placement agencies");
  return user;
}

const trimmed = (s: string | undefined, max = TEXT_MAX) => {
  const t = s?.trim();
  if (t && t.length > max) fail("BAD_REQUEST", `Keep text to ${max} characters or less`);
  return t || undefined;
};

const detailsArgs = {
  name: v.string(),
  contactName: v.optional(v.string()),
  phone: v.optional(v.string()),
  email: v.optional(v.string()),
  website: v.optional(v.string()),
  feeType: feeTypeValidator,
  feePercent: v.optional(v.number()),
  feeFlatCents: v.optional(v.number()),
  paymentTerms: v.optional(v.string()),
  contractOnFile: v.boolean(),
  notes: v.optional(v.string()),
};

type Details = {
  name: string; contactName?: string; phone?: string; email?: string; website?: string;
  feeType: Doc<"placement_agencies">["feeType"]; feePercent?: number; feeFlatCents?: number;
  paymentTerms?: string; contractOnFile: boolean; notes?: string;
};

function cleanDetails(d: Details) {
  const problem = agencyProblem(d);
  if (problem) fail("BAD_REQUEST", problem);
  if (d.website && !/^https?:\/\//i.test(d.website.trim())) fail("BAD_REQUEST", "Website must start with http:// or https://");
  return {
    name: d.name.trim().slice(0, NAME_MAX),
    contactName: trimmed(d.contactName, NAME_MAX),
    phone: trimmed(d.phone, 40),
    email: trimmed(d.email, NAME_MAX),
    website: trimmed(d.website),
    ...cleanFee(d),
    paymentTerms: trimmed(d.paymentTerms),
    contractOnFile: d.contractOnFile,
    notes: trimmed(d.notes, 2000),
  };
}

const summary = (a: Doc<"placement_agencies">) => ({
  _id: a._id,
  name: a.name,
  shared: a.locationId === undefined,
  contactName: a.contactName ?? null,
  phone: a.phone ?? null,
  email: a.email ?? null,
  website: a.website ?? null,
  feeType: a.feeType,
  feePercent: a.feePercent ?? null,
  feeFlatCents: a.feeFlatCents ?? null,
  feeLabel: feeTermsLabel(a),
  paymentTerms: a.paymentTerms ?? null,
  contractOnFile: a.contractOnFile,
  notes: a.notes ?? null,
  isActive: a.isActive,
});

// ─── Queries ────────────────────────────────────────────────────────────────

/** The agency directory for one community, with referrals, move-ins and fees owed. */
export const list = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const locationId = await viewableLocation(ctx, user, args.locationId);
    if (!locationId) return null;
    const agencies = await agenciesFor(ctx, locationId);
    const rows = await Promise.all(
      agencies.map(async (a) => ({ ...summary(a), stats: agencyStats(await referralsAt(ctx, a._id, locationId), a) })),
    );
    return {
      locationId,
      canEdit: await can(ctx, user, "placement_agencies", "edit"),
      canManage: await can(ctx, user, "placement_agencies", "manage"),
      isCorporate: isCorporate(user),
      agencies: rows,
    };
  },
});

/** One agency's referrals at a community, newest first. */
export const referrals = query({
  args: { agencyId: v.string(), locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const agencyId = ctx.db.normalizeId("placement_agencies", args.agencyId);
    const locationId = await viewableLocation(ctx, user, args.locationId);
    if (!agencyId || !locationId) return null;
    const agency = await ctx.db.get("placement_agencies", agencyId);
    if (!agency || !usableAt(agency, locationId)) return null;
    const leads = await referralsAt(ctx, agencyId, locationId);
    return leads
      .sort((a, b) => b._creationTime - a._creationTime)
      .map((l) => ({
        leadId: l._id,
        name: `${l.firstName} ${l.lastName}`,
        stage: l.stage,
        lost: !isMoveIn(l) && !!l.lostAt,
        referredAt: l._creationTime,
        moveInDate: l.moveInDate ?? null,
        advisor: l.agencyAdvisor ?? null,
        feePaidOn: l.agencyFeePaidOn ?? null,
        feeOwed: feeOwed(l, agency),
      }));
  },
});

/** Active agencies to pick from when adding or editing a lead. Empty when the person can't link referrals. */
export const options = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "placement_agencies", "edit"))) return [];
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId || !(await isFeatureOn(ctx, locationId, "placement_agencies"))) return [];
    return (await agenciesFor(ctx, locationId)).filter((a) => a.isActive).map((a) => ({ _id: a._id, name: a.name, feeLabel: feeTermsLabel(a) }));
  },
});

/** The agency on one lead's record, for the profile card. Null when hidden from this person. */
export const forLead = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const lead = await ctx.db.get("leads", args.leadId);
    if (!lead || !lead.locationId || !canAccessLocation(user, lead.locationId)) return null;
    if (!(await viewableLocation(ctx, user, lead.locationId))) return null;
    const agency = lead.agencyId ? await ctx.db.get("placement_agencies", lead.agencyId) : null;
    return {
      agency: agency ? { _id: agency._id, name: agency.name, feeLabel: feeTermsLabel(agency), phone: agency.phone ?? null } : null,
      advisor: lead.agencyAdvisor ?? null,
      feePaidOn: lead.agencyFeePaidOn ?? null,
      movedIn: isMoveIn(lead),
      feeOwed: agency ? feeOwed(lead, agency) : false,
      canEdit: await can(ctx, user, "placement_agencies", "edit"),
    };
  },
});

// ─── Agency mutations (manage) ──────────────────────────────────────────────

export const create = mutation({
  args: { ...detailsArgs, locationId: v.optional(v.id("locations")), shared: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const user = await requireManager(ctx);
    const { locationId: requested, shared, ...details } = args;
    if (shared && !isCorporate(user)) fail("FORBIDDEN", "Only corporate can add company-wide agencies");
    const home = await resolveLocation(ctx, user, requested);
    if (!home) fail("FORBIDDEN", "You don't have access to that community");
    await requireFeature(ctx, home ?? undefined, "placement_agencies");
    const clean = cleanDetails(details);
    const id = await ctx.db.insert("placement_agencies", {
      ...clean,
      locationId: shared ? undefined : home ?? undefined,
      isActive: true,
      createdBy: user._id,
      updatedAt: new Date().toISOString(),
    });
    await logAction(ctx, {
      action: "placement_agency.create", resourceType: "placement_agency", resourceId: id, resourceLabel: clean.name,
      after: clean, description: `Added placement agency ${clean.name} (${feeTermsLabel(clean)})`,
    });
    return id;
  },
});

export const update = mutation({
  args: { id: v.id("placement_agencies"), ...detailsArgs },
  handler: async (ctx, args) => {
    const user = await requireManager(ctx);
    const { id, ...details } = args;
    const before = await ctx.db.get("placement_agencies", id);
    if (!before) return fail("NOT_FOUND", "Agency not found");
    requireAgencyReach(user, before);
    if (before.locationId) await requireFeature(ctx, before.locationId, "placement_agencies");
    const clean = cleanDetails(details);
    // Patch with explicit undefined so cleared fields are removed
    await ctx.db.patch("placement_agencies", id, {
      feePercent: undefined, feeFlatCents: undefined, ...clean, updatedAt: new Date().toISOString(),
    });
    const { _id, _creationTime, createdBy, updatedAt, ...was } = before;
    await logAction(ctx, {
      action: "placement_agency.update", resourceType: "placement_agency", resourceId: id, resourceLabel: clean.name,
      before: was, after: clean, description: `Updated placement agency ${clean.name}`,
    });
  },
});

export const setActive = mutation({
  args: { id: v.id("placement_agencies"), isActive: v.boolean() },
  handler: async (ctx, args) => {
    const user = await requireManager(ctx);
    const agency = await ctx.db.get("placement_agencies", args.id);
    if (!agency) return fail("NOT_FOUND", "Agency not found");
    requireAgencyReach(user, agency);
    await ctx.db.patch("placement_agencies", args.id, { isActive: args.isActive, updatedAt: new Date().toISOString() });
    await logAction(ctx, {
      action: args.isActive ? "placement_agency.restore" : "placement_agency.archive", resourceType: "placement_agency",
      resourceId: args.id, resourceLabel: agency.name,
      description: `${args.isActive ? "Restored" : "Archived"} placement agency ${agency.name}`,
    });
  },
});

/** Deleting is only for mistakes: an agency with referrals is archived instead, so its history stays. */
export const remove = mutation({
  args: { id: v.id("placement_agencies") },
  handler: async (ctx, args) => {
    const user = await requireManager(ctx);
    const agency = await ctx.db.get("placement_agencies", args.id);
    if (!agency) return fail("NOT_FOUND", "Agency not found");
    requireAgencyReach(user, agency);
    const linked = await ctx.db.query("leads").withIndex("by_agency", (q) => q.eq("agencyId", args.id)).first();
    if (linked) fail("CONFLICT", "This agency has referrals. Archive it instead so its history is kept.");
    await ctx.db.delete("placement_agencies", args.id);
    await logAction(ctx, {
      action: "placement_agency.delete", resourceType: "placement_agency", resourceId: args.id, resourceLabel: agency.name,
      description: `Deleted placement agency ${agency.name}`,
    });
  },
});

// ─── Referral mutations (edit) ──────────────────────────────────────────────

/**
 * Checks a lead can be linked to an agency: the person can link referrals, the section is on,
 * and the agency is active and available at the lead's community. Used by lead create too.
 */
export async function requireUsableAgency(
  ctx: MutationCtx, user: Doc<"users">, agencyId: Id<"placement_agencies">, locationId: Id<"locations">,
): Promise<Doc<"placement_agencies">> {
  await requireLevel(ctx, user, "placement_agencies", "edit", "You don't have permission to link referrals to agencies");
  await requireFeature(ctx, locationId, "placement_agencies");
  const agency = await ctx.db.get("placement_agencies", agencyId);
  if (!agency || !usableAt(agency, locationId)) return fail("NOT_FOUND", "Agency not found for this community");
  if (!agency.isActive) fail("BAD_REQUEST", `${agency.name} is archived`);
  return agency;
}

async function editableLead(ctx: MutationCtx, user: Doc<"users">, leadId: Id<"leads">) {
  await requireLevel(ctx, user, "placement_agencies", "edit", "You don't have permission to change referral details");
  const lead = await ctx.db.get("leads", leadId);
  if (!lead) return fail("NOT_FOUND", "Lead not found");
  if (!lead.locationId || !canAccessLocation(user, lead.locationId)) fail("FORBIDDEN", "Not authorized for this community");
  await requireFeature(ctx, lead.locationId, "placement_agencies");
  return lead;
}

export const linkLead = mutation({
  args: { leadId: v.id("leads"), agencyId: v.union(v.id("placement_agencies"), v.null()), advisor: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const lead = await editableLead(ctx, user, args.leadId);
    const advisor = trimmed(args.advisor, NAME_MAX);
    const name = `${lead.firstName} ${lead.lastName}`;
    if (args.agencyId === null) {
      await ctx.db.patch("leads", lead._id, { agencyId: undefined, agencyAdvisor: undefined, agencyFeePaidOn: undefined });
      await logAction(ctx, {
        action: "lead.agency_unlink", resourceType: "lead", resourceId: lead._id, resourceLabel: name, leadId: lead._id,
        description: "Removed the placement agency referral",
      });
      return;
    }
    const agency = lead.agencyId === args.agencyId
      ? await ctx.db.get("placement_agencies", args.agencyId) // keep an archived agency that's already linked
      : await requireUsableAgency(ctx, user, args.agencyId, lead.locationId!);
    if (!agency) return fail("NOT_FOUND", "Agency not found");
    const changed = lead.agencyId !== args.agencyId;
    await ctx.db.patch("leads", lead._id, {
      agencyId: args.agencyId, agencyAdvisor: advisor, ...(changed && { agencyFeePaidOn: undefined }),
    });
    await logAction(ctx, {
      action: "lead.agency_link", resourceType: "lead", resourceId: lead._id, resourceLabel: name, leadId: lead._id,
      description: `Referred by ${agency.name}${advisor ? ` (advisor ${advisor})` : ""}`,
    });
  },
});

export const setFeePaid = mutation({
  args: { leadId: v.id("leads"), paidOn: v.union(v.string(), v.null()) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const lead = await editableLead(ctx, user, args.leadId);
    if (!lead.agencyId) fail("BAD_REQUEST", "This lead isn't linked to an agency");
    if (args.paidOn !== null) {
      if (!isMoveIn(lead)) fail("BAD_REQUEST", "A referral fee is only due after move-in");
      if (!isDay(args.paidOn)) fail("BAD_REQUEST", "Pick the date the fee was paid");
    }
    await ctx.db.patch("leads", lead._id, { agencyFeePaidOn: args.paidOn ?? undefined });
    await logAction(ctx, {
      action: "lead.agency_fee", resourceType: "lead", resourceId: lead._id, resourceLabel: `${lead.firstName} ${lead.lastName}`,
      leadId: lead._id, description: args.paidOn ? `Referral fee marked paid on ${args.paidOn}` : "Referral fee marked unpaid",
    });
  },
});
