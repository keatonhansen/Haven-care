import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { fail, requireUser } from "./maintenanceAccess.ts";
import { canAccessLocation, getCurrentUser, isCorporate, resolveLocation } from "./locationScope.ts";
import { can, requireLevel } from "./permissionGuard.ts";
import { isFeatureOn, requireFeature } from "./featureGuard.ts";
import { logAction } from "./auditLog.ts";
import {
  assignmentProblem, isCurrent, NAME_MAX, PARTNER_TYPE_LABELS, partnerCounts, partnerProblem, partnerTypeValidator, ROLE_MAX, TEXT_MAX,
} from "./carePartnersLogic.ts";

type Ctx = QueryCtx | MutationCtx;

// Caps keep one busy partner or community within the read budget
const PARTNER_CAP = 500;
const ASSIGNMENT_CAP = 1000;
const PER_RESIDENT_CAP = 100;

const todayUtc = () => new Date().toISOString().slice(0, 10);

/** Partners a community can use: its own plus the company-wide ones. */
async function partnersFor(ctx: Ctx, locationId: Id<"locations">) {
  const own = await ctx.db.query("care_partners").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(PARTNER_CAP);
  const shared = await ctx.db.query("care_partners").withIndex("by_location", (q) => q.eq("locationId", undefined)).take(PARTNER_CAP);
  return [...own, ...shared].sort((a, b) => a.name.localeCompare(b.name));
}

const usableAt = (p: Doc<"care_partners">, locationId: Id<"locations">) => p.locationId === undefined || p.locationId === locationId;

const assignmentsAt = (ctx: Ctx, partnerId: Id<"care_partners">, locationId: Id<"locations">) =>
  ctx.db.query("resident_care_partners")
    .withIndex("by_partner_and_location", (q) => q.eq("partnerId", partnerId).eq("locationId", locationId))
    .take(ASSIGNMENT_CAP);

/** The community a page shows, when the person can see partners there and the section is on. */
async function viewableLocation(ctx: Ctx, user: Doc<"users">, requested: Id<"locations"> | undefined) {
  if (!(await can(ctx, user, "care_partners", "view"))) return null;
  const locationId = await resolveLocation(ctx, user, requested);
  if (!locationId || !(await isFeatureOn(ctx, locationId, "care_partners"))) return null;
  return locationId;
}

function requirePartnerReach(user: Doc<"users">, p: Doc<"care_partners">) {
  if (p.locationId === undefined ? !isCorporate(user) : !canAccessLocation(user, p.locationId)) {
    fail("FORBIDDEN", p.locationId === undefined ? "Only corporate can change company-wide partners" : "That partner belongs to another community");
  }
}

async function requireManager(ctx: MutationCtx) {
  const user = await requireUser(ctx);
  await requireLevel(ctx, user, "care_partners", "manage", "You don't have permission to manage care partners");
  return user;
}

const trimmed = (s: string | undefined, max = TEXT_MAX) => {
  const t = s?.trim();
  if (t && t.length > max) fail("BAD_REQUEST", `Keep text to ${max} characters or less`);
  return t || undefined;
};

const detailsArgs = {
  name: v.string(),
  type: partnerTypeValidator,
  contactName: v.optional(v.string()),
  phone: v.optional(v.string()),
  fax: v.optional(v.string()),
  email: v.optional(v.string()),
  address: v.optional(v.string()),
  website: v.optional(v.string()),
  notes: v.optional(v.string()),
};

type Details = {
  name: string; type: Doc<"care_partners">["type"]; contactName?: string; phone?: string; fax?: string;
  email?: string; address?: string; website?: string; notes?: string;
};

function cleanDetails(d: Details) {
  const problem = partnerProblem(d);
  if (problem) fail("BAD_REQUEST", problem);
  return {
    name: d.name.trim(),
    type: d.type,
    contactName: trimmed(d.contactName, NAME_MAX),
    phone: trimmed(d.phone, 40),
    fax: trimmed(d.fax, 40),
    email: trimmed(d.email, NAME_MAX),
    address: trimmed(d.address),
    website: trimmed(d.website),
    notes: trimmed(d.notes, 2000),
  };
}

const summary = (p: Doc<"care_partners">) => ({
  _id: p._id,
  name: p.name,
  type: p.type,
  typeLabel: PARTNER_TYPE_LABELS[p.type],
  shared: p.locationId === undefined,
  contactName: p.contactName ?? null,
  phone: p.phone ?? null,
  fax: p.fax ?? null,
  email: p.email ?? null,
  address: p.address ?? null,
  website: p.website ?? null,
  notes: p.notes ?? null,
  isActive: p.isActive,
});

const residentName = (l: Doc<"leads"> | null) => (l ? `${l.firstName} ${l.lastName}` : "Removed resident");

// ─── Queries ────────────────────────────────────────────────────────────────

/** The partner directory for one community, with how many residents each serves. */
export const list = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const locationId = await viewableLocation(ctx, user, args.locationId);
    if (!locationId) return null;
    const partners = await partnersFor(ctx, locationId);
    const rows = await Promise.all(
      partners.map(async (p) => ({ ...summary(p), counts: partnerCounts(await assignmentsAt(ctx, p._id, locationId)) })),
    );
    return {
      locationId,
      canEdit: await can(ctx, user, "care_partners", "edit"),
      canManage: await can(ctx, user, "care_partners", "manage"),
      isCorporate: isCorporate(user),
      partners: rows,
    };
  },
});

/** The residents one partner serves at a community: current first, then past. */
export const residents = query({
  args: { partnerId: v.string(), locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const partnerId = ctx.db.normalizeId("care_partners", args.partnerId);
    const locationId = await viewableLocation(ctx, user, args.locationId);
    if (!partnerId || !locationId) return null;
    const partner = await ctx.db.get("care_partners", partnerId);
    if (!partner || !usableAt(partner, locationId)) return null;
    const links = await assignmentsAt(ctx, partnerId, locationId);
    const rows = await Promise.all(
      links.map(async (a) => {
        const lead = await ctx.db.get("leads", a.leadId);
        return {
          _id: a._id,
          leadId: a.leadId,
          name: residentName(lead),
          unit: lead?.unitNumber ?? null,
          stage: lead?.stage ?? null,
          role: a.role ?? null,
          startedOn: a.startedOn ?? null,
          endedOn: a.endedOn ?? null,
        };
      }),
    );
    return rows.sort((a, b) => Number(!!a.endedOn) - Number(!!b.endedOn) || a.name.localeCompare(b.name));
  },
});

/** Active partners to pick from when linking one to a resident. Empty when the person can't link. */
export const options = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "care_partners", "edit"))) return [];
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId || !(await isFeatureOn(ctx, locationId, "care_partners"))) return [];
    return (await partnersFor(ctx, locationId))
      .filter((p) => p.isActive)
      .map((p) => ({ _id: p._id, name: p.name, type: p.type, typeLabel: PARTNER_TYPE_LABELS[p.type] }));
  },
});

/** The partners serving one resident, for the profile card. Null when hidden from this person. */
export const forLead = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const lead = await ctx.db.get("leads", args.leadId);
    if (!lead || !lead.locationId || !canAccessLocation(user, lead.locationId)) return null;
    if (!(await viewableLocation(ctx, user, lead.locationId))) return null;
    const links = await ctx.db.query("resident_care_partners").withIndex("by_lead", (q) => q.eq("leadId", lead._id)).take(PER_RESIDENT_CAP);
    const rows = await Promise.all(
      links.map(async (a) => {
        const p = await ctx.db.get("care_partners", a.partnerId);
        return {
          _id: a._id,
          partnerId: a.partnerId,
          name: p?.name ?? "Removed partner",
          type: p?.type ?? "other",
          typeLabel: p ? PARTNER_TYPE_LABELS[p.type] : "Other",
          phone: p?.phone ?? null,
          fax: p?.fax ?? null,
          contactName: p?.contactName ?? null,
          role: a.role ?? null,
          startedOn: a.startedOn ?? null,
          endedOn: a.endedOn ?? null,
          addedByName: a.addedByName,
        };
      }),
    );
    return {
      current: rows.filter((r) => !r.endedOn).sort((a, b) => a.typeLabel.localeCompare(b.typeLabel) || a.name.localeCompare(b.name)),
      past: rows.filter((r) => !!r.endedOn).sort((a, b) => (b.endedOn ?? "").localeCompare(a.endedOn ?? "")),
      canEdit: await can(ctx, user, "care_partners", "edit"),
    };
  },
});

// ─── Partner mutations (manage) ─────────────────────────────────────────────

export const create = mutation({
  args: { ...detailsArgs, locationId: v.optional(v.id("locations")), shared: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const user = await requireManager(ctx);
    const { locationId: requested, shared, ...details } = args;
    if (shared && !isCorporate(user)) fail("FORBIDDEN", "Only corporate can add company-wide partners");
    const home = await resolveLocation(ctx, user, requested);
    if (!home) return fail("FORBIDDEN", "You don't have access to that community");
    await requireFeature(ctx, home, "care_partners");
    const clean = cleanDetails(details);
    const id = await ctx.db.insert("care_partners", {
      ...clean,
      locationId: shared ? undefined : home,
      isActive: true,
      createdBy: user._id,
      updatedAt: new Date().toISOString(),
    });
    await logAction(ctx, {
      action: "care_partner.create", resourceType: "care_partner", resourceId: id, resourceLabel: clean.name,
      after: clean, description: `Added care partner ${clean.name} (${PARTNER_TYPE_LABELS[clean.type]})`,
    });
    return id;
  },
});

export const update = mutation({
  args: { id: v.id("care_partners"), ...detailsArgs },
  handler: async (ctx, args) => {
    const user = await requireManager(ctx);
    const { id, ...details } = args;
    const before = await ctx.db.get("care_partners", id);
    if (!before) return fail("NOT_FOUND", "Partner not found");
    requirePartnerReach(user, before);
    if (before.locationId) await requireFeature(ctx, before.locationId, "care_partners");
    const clean = cleanDetails(details);
    await ctx.db.patch("care_partners", id, { ...clean, updatedAt: new Date().toISOString() });
    const { _id, _creationTime, createdBy, updatedAt, ...was } = before;
    await logAction(ctx, {
      action: "care_partner.update", resourceType: "care_partner", resourceId: id, resourceLabel: clean.name,
      before: was, after: clean, description: `Updated care partner ${clean.name}`,
    });
  },
});

export const setActive = mutation({
  args: { id: v.id("care_partners"), isActive: v.boolean() },
  handler: async (ctx, args) => {
    const user = await requireManager(ctx);
    const partner = await ctx.db.get("care_partners", args.id);
    if (!partner) return fail("NOT_FOUND", "Partner not found");
    requirePartnerReach(user, partner);
    await ctx.db.patch("care_partners", args.id, { isActive: args.isActive, updatedAt: new Date().toISOString() });
    await logAction(ctx, {
      action: args.isActive ? "care_partner.restore" : "care_partner.archive", resourceType: "care_partner",
      resourceId: args.id, resourceLabel: partner.name,
      description: `${args.isActive ? "Restored" : "Archived"} care partner ${partner.name}`,
    });
  },
});

/** Deleting is only for mistakes: a partner that has served residents is archived instead, so history stays. */
export const remove = mutation({
  args: { id: v.id("care_partners") },
  handler: async (ctx, args) => {
    const user = await requireManager(ctx);
    const partner = await ctx.db.get("care_partners", args.id);
    if (!partner) return fail("NOT_FOUND", "Partner not found");
    requirePartnerReach(user, partner);
    const linked = await ctx.db.query("resident_care_partners")
      .withIndex("by_partner_and_location", (q) => q.eq("partnerId", args.id)).first();
    if (linked) fail("CONFLICT", "This partner has served residents. Archive it instead so its history is kept.");
    await ctx.db.delete("care_partners", args.id);
    await logAction(ctx, {
      action: "care_partner.delete", resourceType: "care_partner", resourceId: args.id, resourceLabel: partner.name,
      description: `Deleted care partner ${partner.name}`,
    });
  },
});

// ─── Resident links (edit) ──────────────────────────────────────────────────

async function editableLead(ctx: MutationCtx, user: Doc<"users">, leadId: Id<"leads">) {
  await requireLevel(ctx, user, "care_partners", "edit", "You don't have permission to change a resident's care partners");
  const lead = await ctx.db.get("leads", leadId);
  if (!lead) return fail("NOT_FOUND", "Resident not found");
  if (!lead.locationId || !canAccessLocation(user, lead.locationId)) return fail("FORBIDDEN", "Not authorized for this community");
  await requireFeature(ctx, lead.locationId, "care_partners");
  return { lead, locationId: lead.locationId };
}

async function editableLink(ctx: MutationCtx, user: Doc<"users">, id: Id<"resident_care_partners">) {
  const link = await ctx.db.get("resident_care_partners", id);
  if (!link) return fail("NOT_FOUND", "That link no longer exists");
  const { lead } = await editableLead(ctx, user, link.leadId);
  const partner = await ctx.db.get("care_partners", link.partnerId);
  return { link, lead, partnerName: partner?.name ?? "a partner" };
}

export const assign = mutation({
  args: { leadId: v.id("leads"), partnerId: v.id("care_partners"), role: v.optional(v.string()), startedOn: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const { lead, locationId } = await editableLead(ctx, user, args.leadId);
    const partner = await ctx.db.get("care_partners", args.partnerId);
    if (!partner || !usableAt(partner, locationId)) return fail("NOT_FOUND", "Partner not found for this community");
    if (!partner.isActive) fail("BAD_REQUEST", `${partner.name} is archived`);
    const problem = assignmentProblem(args, todayUtc());
    if (problem) fail("BAD_REQUEST", problem);
    const existing = await ctx.db.query("resident_care_partners").withIndex("by_lead", (q) => q.eq("leadId", lead._id)).take(PER_RESIDENT_CAP);
    if (existing.some((a) => a.partnerId === partner._id && isCurrent(a))) {
      fail("CONFLICT", `${partner.name} is already linked to this resident`);
    }
    const role = trimmed(args.role, ROLE_MAX);
    const id = await ctx.db.insert("resident_care_partners", {
      leadId: lead._id, partnerId: partner._id, locationId, role, startedOn: args.startedOn || undefined,
      addedByName: user.name ?? user.email ?? "Staff", addedAt: new Date().toISOString(),
    });
    await logAction(ctx, {
      action: "lead.care_partner_add", resourceType: "lead", resourceId: lead._id, resourceLabel: `${lead.firstName} ${lead.lastName}`,
      leadId: lead._id, description: `${PARTNER_TYPE_LABELS[partner.type]}: ${partner.name} now serves this resident${role ? ` (${role})` : ""}`,
    });
    return id;
  },
});

/** Marks a partner as no longer serving the resident. The link stays as history. */
export const endAssignment = mutation({
  args: { id: v.id("resident_care_partners"), endedOn: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const { link, lead, partnerName } = await editableLink(ctx, user, args.id);
    if (link.endedOn) fail("CONFLICT", "This partner has already stopped serving them");
    const problem = assignmentProblem({ startedOn: args.endedOn }, todayUtc());
    if (problem) fail("BAD_REQUEST", problem.replace("start", "end"));
    if (link.startedOn && args.endedOn < link.startedOn) fail("BAD_REQUEST", "The end date can't be before the start date");
    await ctx.db.patch("resident_care_partners", link._id, { endedOn: args.endedOn });
    await logAction(ctx, {
      action: "lead.care_partner_end", resourceType: "lead", resourceId: lead._id, resourceLabel: `${lead.firstName} ${lead.lastName}`,
      leadId: lead._id, description: `${partnerName} stopped serving this resident on ${args.endedOn}`,
    });
  },
});

/** Removes a link added by mistake. */
export const removeAssignment = mutation({
  args: { id: v.id("resident_care_partners") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const { link, lead, partnerName } = await editableLink(ctx, user, args.id);
    await ctx.db.delete("resident_care_partners", link._id);
    await logAction(ctx, {
      action: "lead.care_partner_remove", resourceType: "lead", resourceId: lead._id, resourceLabel: `${lead.firstName} ${lead.lastName}`,
      leadId: lead._id, description: `Removed ${partnerName} from this resident's care partners`,
    });
  },
});
