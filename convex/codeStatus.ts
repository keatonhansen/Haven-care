import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, getCurrentUser, resolveLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { fail } from "./maintenanceAccess.ts";
import {
  CODE_STATUS_LABELS, FORM_KIND_LABELS, addMonths, boardFlags, codeStatusValidator, formKindValidator,
  urgency, validateForm, validateReview,
} from "./codeStatusLogic.ts";

import { can } from "./permissionGuard.ts";

const MAX_FORMS = 30;
const MAX_REVIEWS = 30;
const MAX_BOARD = 500;

const staffName = (u: Doc<"users">) => u.name ?? u.email ?? "Staff";
const residentName = (l: Doc<"leads">) => `${l.firstName} ${l.lastName}`.trim();
const trimmed = (s: string | undefined) => s?.trim() || undefined;
/** Changing a resident's code status is a licensed clinical decision. Every staff member can see it. */
const canEdit = (ctx: QueryCtx | MutationCtx, u: Doc<"users">) => can(ctx, u, "code_status", "edit");

type Scope = { user: Doc<"users">; lead: Doc<"leads">; locationId: Id<"locations"> };

async function viewScope(ctx: QueryCtx | MutationCtx, leadId: Id<"leads">): Promise<Scope | null> {
  const user = await getCurrentUser(ctx);
  if (!user?.role) return null;
  const lead = await ctx.db.get("leads", leadId);
  if (!lead?.locationId || !canAccessLocation(user, lead.locationId)) return null;
  return { user, lead, locationId: lead.locationId };
}

async function requireEditor(ctx: MutationCtx, leadId: Id<"leads">): Promise<Scope> {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Please sign in");
  const scope = await viewScope(ctx, leadId);
  if (!scope) return fail("FORBIDDEN", "You don't have access to this resident");
  if (!(await canEdit(ctx, scope.user))) return fail("FORBIDDEN", "Only nursing, clinical or admin staff can change code status");
  return scope;
}

const formsOf = (ctx: QueryCtx, leadId: Id<"leads">) =>
  ctx.db.query("advance_directive_forms").withIndex("by_lead", (q) => q.eq("leadId", leadId)).order("desc").take(MAX_FORMS);

// ─── Queries ─────────────────────────────────────────────────────────────────

/** Code status, forms on file and the review history for one resident. */
export const forResident = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, { leadId }) => {
    const scope = await viewScope(ctx, leadId);
    if (!scope) return null;
    const [forms, reviews] = await Promise.all([
      formsOf(ctx, leadId),
      ctx.db.query("code_status_reviews").withIndex("by_lead", (q) => q.eq("leadId", leadId)).order("desc").take(MAX_REVIEWS),
    ]);
    const withUrls = await Promise.all(forms.map(async (f) => ({
      _id: f._id, kind: f.kind, signedOn: f.signedOn, expiresOn: f.expiresOn ?? null, physicianName: f.physicianName ?? null,
      notes: f.notes ?? null, fileName: f.fileName ?? null, active: f.active, addedByName: f.addedByName,
      retiredAt: f.retiredAt ?? null, retiredByName: f.retiredByName ?? null,
      fileUrl: f.storageId ? await ctx.storage.getUrl(f.storageId) : null,
    })));
    const { lead } = scope;
    return {
      canEdit: await canEdit(ctx, scope.user),
      status: lead.advanceDirective ?? null,
      notes: lead.advanceDirectiveNotes ?? null,
      reviewedOn: lead.codeStatusReviewedOn ?? null,
      nextReview: lead.codeStatusNextReview ?? null,
      forms: withUrls,
      reviews: reviews.map((r) => ({
        _id: r._id, status: r.status, previousStatus: r.previousStatus ?? null, reviewedOn: r.reviewedOn, nextReviewOn: r.nextReviewOn,
        confirmedWith: r.confirmedWith ?? null, notes: r.notes ?? null, reviewedByName: r.reviewedByName,
      })),
    };
  },
});

/** Every current resident's code status for a community, with what needs attention. */
export const board = query({
  args: { locationId: v.optional(v.id("locations")), today: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user?.role) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return null;
    const [residents, forms] = await Promise.all([
      ctx.db.query("leads").withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "moved_in")).take(MAX_BOARD),
      ctx.db.query("advance_directive_forms").withIndex("by_location_and_active", (q) => q.eq("locationId", locationId).eq("active", true)).take(MAX_BOARD * 4),
    ]);
    const formsByLead = new Map<Id<"leads">, { kind: Doc<"advance_directive_forms">["kind"]; expiresOn?: string }[]>();
    for (const f of forms) {
      const list = formsByLead.get(f.leadId) ?? [];
      list.push({ kind: f.kind, expiresOn: f.expiresOn });
      formsByLead.set(f.leadId, list);
    }
    const rows = residents.map((r) => {
      const active = formsByLead.get(r._id) ?? [];
      const flags = boardFlags(r.advanceDirective, r.codeStatusNextReview, active, args.today);
      return {
        leadId: r._id,
        name: residentName(r),
        preferredName: r.preferredName ?? null,
        unitNumber: r.unitNumber ?? null,
        careLevel: r.careLevel ?? null,
        mobilityAids: r.mobilityAids ?? null,
        status: r.advanceDirective ?? null,
        notes: r.advanceDirectiveNotes ?? null,
        nextReview: r.codeStatusNextReview ?? null,
        formKinds: active.map((f) => f.kind),
        flags,
      };
    });
    rows.sort((a, b) => urgency(a.flags) - urgency(b.flags) || a.name.localeCompare(b.name));
    return { locationId, canEdit: await canEdit(ctx, user), rows, truncated: residents.length === MAX_BOARD };
  },
});

// ─── Mutations ───────────────────────────────────────────────────────────────

/** Confirm or change code status. Always records a review and sets the next review date. */
export const review = mutation({
  args: {
    leadId: v.id("leads"),
    status: codeStatusValidator,
    notes: v.optional(v.string()),
    confirmedWith: v.optional(v.string()),
    nextReviewOn: v.optional(v.string()),
    today: v.string(),
  },
  handler: async (ctx, args) => {
    const scope = await requireEditor(ctx, args.leadId);
    const nextReviewOn = args.nextReviewOn ?? addMonths(args.today, 12);
    const problem = validateReview({ ...args, nextReviewOn });
    if (problem) return fail("BAD_REQUEST", problem);
    const previous = scope.lead.advanceDirective;
    const notes = trimmed(args.notes);
    await ctx.db.insert("code_status_reviews", {
      leadId: scope.lead._id, locationId: scope.locationId, status: args.status, previousStatus: previous,
      reviewedOn: args.today, nextReviewOn, confirmedWith: trimmed(args.confirmedWith), notes, reviewedByName: staffName(scope.user),
    });
    await ctx.db.patch("leads", scope.lead._id, {
      advanceDirective: args.status, advanceDirectiveNotes: notes, codeStatusReviewedOn: args.today, codeStatusNextReview: nextReviewOn,
    });
    const changed = previous !== args.status;
    await logAction(ctx, {
      action: "update", resourceType: "code_status", resourceId: scope.lead._id, resourceLabel: residentName(scope.lead),
      before: { status: previous ?? null }, after: { status: args.status },
      description: changed
        ? `Changed ${residentName(scope.lead)}'s code status to ${CODE_STATUS_LABELS[args.status]}`
        : `Confirmed ${residentName(scope.lead)}'s code status (${CODE_STATUS_LABELS[args.status]})`,
      leadId: scope.lead._id,
    });
    return null;
  },
});

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return fail("UNAUTHENTICATED", "Please sign in");
    if (!(await canEdit(ctx, user))) return fail("FORBIDDEN", "Only nursing, clinical or admin staff can add directive forms");
    return await ctx.storage.generateUploadUrl();
  },
});

export const addForm = mutation({
  args: {
    leadId: v.id("leads"),
    kind: formKindValidator,
    signedOn: v.string(),
    expiresOn: v.optional(v.string()),
    physicianName: v.optional(v.string()),
    notes: v.optional(v.string()),
    storageId: v.optional(v.id("_storage")),
    fileName: v.optional(v.string()),
    replacePrevious: v.boolean(),
    today: v.string(),
  },
  handler: async (ctx, args) => {
    const scope = await requireEditor(ctx, args.leadId);
    const problem = validateForm(args);
    if (problem) return fail("BAD_REQUEST", problem);
    const forms = await formsOf(ctx, args.leadId);
    if (forms.filter((f) => f.active).length >= MAX_FORMS) return fail("BAD_REQUEST", "Retire old forms before adding more");
    const now = new Date().toISOString();
    const by = staffName(scope.user);
    // A new POLST replaces the old POLST, and so on, so only one of each kind stays current
    if (args.replacePrevious) {
      for (const f of forms) {
        if (f.active && f.kind === args.kind) {
          await ctx.db.patch("advance_directive_forms", f._id, { active: false, retiredAt: now, retiredByName: by });
        }
      }
    }
    const id = await ctx.db.insert("advance_directive_forms", {
      leadId: scope.lead._id, locationId: scope.locationId, kind: args.kind, signedOn: args.signedOn,
      expiresOn: args.expiresOn, physicianName: trimmed(args.physicianName), notes: trimmed(args.notes),
      storageId: args.storageId, fileName: trimmed(args.fileName), active: true, addedAt: now, addedByName: by,
    });
    await logAction(ctx, {
      action: "create", resourceType: "advance_directive_form", resourceId: id, resourceLabel: FORM_KIND_LABELS[args.kind],
      description: `Added ${FORM_KIND_LABELS[args.kind]} for ${residentName(scope.lead)} (signed ${args.signedOn})`, leadId: scope.lead._id,
    });
    return id;
  },
});

/** Marks a form as no longer current (revoked or superseded). Kept for the record. */
export const retireForm = mutation({
  args: { id: v.id("advance_directive_forms") },
  handler: async (ctx, { id }) => {
    const form = await ctx.db.get("advance_directive_forms", id);
    if (!form) return fail("NOT_FOUND", "Form not found");
    const scope = await requireEditor(ctx, form.leadId);
    if (!form.active) return fail("CONFLICT", "This form is already retired");
    await ctx.db.patch("advance_directive_forms", id, { active: false, retiredAt: new Date().toISOString(), retiredByName: staffName(scope.user) });
    await logAction(ctx, {
      action: "update", resourceType: "advance_directive_form", resourceId: id, resourceLabel: FORM_KIND_LABELS[form.kind],
      description: `Retired ${FORM_KIND_LABELS[form.kind]} for ${residentName(scope.lead)}`, leadId: scope.lead._id,
    });
    return null;
  },
});
