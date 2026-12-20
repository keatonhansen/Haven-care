import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, getCurrentUser, resolveLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { fail } from "./maintenanceAccess.ts";
import { can, rolesWith } from "./permissionGuard.ts";
import { isFeatureOn, requireFeature } from "./featureGuard.ts";
import type { Level } from "./permissionsLogic.ts";
import {
  LIMITS, abnormalSummary, componentInputValidator, resolveComponents, validateOrder, validateResultDay,
} from "./labsLogic.ts";

const MAX_PER_RESIDENT = 60;
const MAX_QUEUE = 300;
const MAX_RESIDENTS = 500;
const MAX_LINKABLE_ORDERS = 20;
const MAX_FILE_NAME = 120;

const staffName = (u: Doc<"users">) => u.name ?? u.email ?? "Staff";
const residentName = (l: Doc<"leads">) => `${l.firstName} ${l.lastName}`.trim();
const clip = (s: string | undefined, max: number) => s?.trim().slice(0, max) || undefined;

type Scope = { user: Doc<"users">; lead: Doc<"leads">; locationId: Id<"locations"> };

/** The resident and community if the person may work labs there at `need`; null otherwise. */
async function residentScope(ctx: QueryCtx | MutationCtx, leadId: Id<"leads">, need: Level): Promise<Scope | null> {
  const user = await getCurrentUser(ctx);
  if (!user?.role || !(await can(ctx, user, "labs", need))) return null;
  const lead = await ctx.db.get("leads", leadId);
  if (!lead?.locationId || !canAccessLocation(user, lead.locationId)) return null;
  if (!(await isFeatureOn(ctx, lead.locationId, "labs"))) return null;
  return { user, lead, locationId: lead.locationId };
}

async function requireScope(ctx: MutationCtx, leadId: Id<"leads">, need: Level, message: string): Promise<Scope> {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Please sign in");
  const lead = await ctx.db.get("leads", leadId);
  if (!lead?.locationId || !canAccessLocation(user, lead.locationId)) return fail("FORBIDDEN", "You don't have access to this resident");
  await requireFeature(ctx, lead.locationId, "labs");
  if (!(await can(ctx, user, "labs", need))) return fail("FORBIDDEN", message);
  return { user, lead, locationId: lead.locationId };
}

async function labFor(ctx: MutationCtx, id: Id<"lab_orders">, need: Level, message: string) {
  const lab = await ctx.db.get("lab_orders", id);
  if (!lab) return fail("NOT_FOUND", "Lab not found");
  const scope = await requireScope(ctx, lab.leadId, need, message);
  return { lab, scope };
}

/** Tells everyone who reviews labs at the community about an abnormal result. */
async function alertReviewers(ctx: MutationCtx, locationId: Id<"locations">, lab: Doc<"lab_orders">, lead: Doc<"leads">, summary: string) {
  const roles = await rolesWith(ctx, "labs", "manage", locationId);
  const staff = await ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(200);
  const title = `${lab.critical ? "Critical" : "Abnormal"} lab: ${residentName(lead)}`;
  const body = `${lab.testName}${summary ? `: ${summary}` : ""}. Review it on the Lab Results page.`;
  for (const u of staff) {
    if (!u.role || u.isActive === false || !(roles as Set<string>).has(u.role)) continue;
    await ctx.db.insert("notifications", { userId: u._id, type: "lab_abnormal", title, body, leadId: lead._id });
  }
}

const labView = async (ctx: QueryCtx, l: Doc<"lab_orders">) => ({
  _id: l._id, leadId: l.leadId, testName: l.testName, labName: l.labName ?? null, orderedBy: l.orderedBy ?? null,
  orderedOn: l.orderedOn, dueOn: l.dueOn, notes: l.notes ?? null, status: l.status, physicianOrderId: l.physicianOrderId ?? null,
  resultedOn: l.resultedOn ?? null, components: l.components ?? [], summary: l.summary ?? null,
  abnormal: !!l.abnormal, critical: !!l.critical, reportFileName: l.reportFileName ?? null,
  reportUrl: l.reportStorageId ? await ctx.storage.getUrl(l.reportStorageId) : null,
  enteredByName: l.enteredByName, resultedByName: l.resultedByName ?? null,
  reviewedAt: l.reviewedAt ?? null, reviewedByName: l.reviewedByName ?? null, reviewNote: l.reviewNote ?? null,
  providerNotified: !!l.providerNotified, cancelReason: l.cancelReason ?? null, cancelledByName: l.cancelledByName ?? null,
});

// ─── Queries ─────────────────────────────────────────────────────────────────

/** Every lab for one resident, newest order first, plus their physician orders to link to. */
export const forResident = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, { leadId }) => {
    const scope = await residentScope(ctx, leadId, "view");
    if (!scope) return null;
    const [labs, canEdit, canReview] = await Promise.all([
      ctx.db.query("lab_orders").withIndex("by_lead_and_ordered", (q) => q.eq("leadId", leadId)).order("desc").take(MAX_PER_RESIDENT),
      can(ctx, scope.user, "labs", "edit"),
      can(ctx, scope.user, "labs", "manage"),
    ]);
    const orders = canEdit
      ? await ctx.db.query("physician_orders").withIndex("by_lead", (q) => q.eq("leadId", leadId)).order("desc").take(MAX_LINKABLE_ORDERS)
      : [];
    const orderLabel = new Map(orders.map((o) => [o._id, `${o.medicationName} ${o.dose} · ${o.physicianName}`]));
    return {
      canEdit, canReview,
      labs: await Promise.all(labs.map(async (l) => ({
        ...(await labView(ctx, l)),
        physicianOrderLabel: l.physicianOrderId ? orderLabel.get(l.physicianOrderId) ?? "Physician order" : null,
      }))),
      physicianOrders: orders.map((o) => ({ _id: o._id, label: orderLabel.get(o._id)!, submittedAt: o.submittedAt })),
    };
  },
});

/** Labs still waiting for a result and abnormal results waiting for a nurse, for one community. */
export const board = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user?.role || !(await can(ctx, user, "labs", "view"))) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId || !(await isFeatureOn(ctx, locationId, "labs"))) return null;
    const [pending, review, canEdit, canReview] = await Promise.all([
      ctx.db.query("lab_orders").withIndex("by_location_and_queue_and_due", (q) => q.eq("locationId", locationId).eq("queue", "pending")).take(MAX_QUEUE),
      ctx.db.query("lab_orders").withIndex("by_location_and_queue_and_due", (q) => q.eq("locationId", locationId).eq("queue", "review")).take(MAX_QUEUE),
      can(ctx, user, "labs", "edit"),
      can(ctx, user, "labs", "manage"),
    ]);
    const leadIds = [...new Set([...pending, ...review].map((l) => l.leadId))];
    const leads = await Promise.all(leadIds.map((id) => ctx.db.get("leads", id)));
    const names = new Map(leads.flatMap((l) => (l ? [[l._id, { name: residentName(l), unit: l.unitNumber ?? null }] as const] : [])));
    const withName = async (l: Doc<"lab_orders">) => ({
      ...(await labView(ctx, l)),
      residentName: names.get(l.leadId)?.name ?? "Unknown resident",
      unit: names.get(l.leadId)?.unit ?? null,
    });
    return {
      locationId, canEdit, canReview,
      pending: await Promise.all(pending.map(withName)),
      // Critical first, then oldest
      review: (await Promise.all(review.map(withName))).sort((a, b) => Number(b.critical) - Number(a.critical) || a.dueOn.localeCompare(b.dueOn)),
      truncated: pending.length === MAX_QUEUE || review.length === MAX_QUEUE,
    };
  },
});

/** Finished labs at a community, most recently due first. */
export const recent = query({
  args: { locationId: v.optional(v.id("locations")), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const empty = { page: [], isDone: true, continueCursor: "" };
    const user = await getCurrentUser(ctx);
    if (!user?.role || !(await can(ctx, user, "labs", "view"))) return empty;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId || !(await isFeatureOn(ctx, locationId, "labs"))) return empty;
    const result = await ctx.db
      .query("lab_orders")
      .withIndex("by_location_and_queue_and_due", (q) => q.eq("locationId", locationId).eq("queue", "done"))
      .order("desc")
      .paginate(args.paginationOpts);
    return {
      ...result,
      page: await Promise.all(result.page.map(async (l) => {
        const lead = await ctx.db.get("leads", l.leadId);
        return { ...(await labView(ctx, l)), residentName: lead ? residentName(lead) : "Unknown resident", unit: lead?.unitNumber ?? null };
      })),
    };
  },
});

/** Current residents, for picking who a new lab is for. */
export const residents = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user?.role || !(await can(ctx, user, "labs", "edit"))) return [];
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return [];
    const rows = await ctx.db.query("leads").withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "moved_in")).take(MAX_RESIDENTS);
    return rows
      .map((r) => ({ _id: r._id, name: residentName(r), unit: r.unitNumber ?? null, primaryPhysician: r.primaryPhysician ?? null }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

// ─── Mutations ───────────────────────────────────────────────────────────────

const EDIT_MESSAGE = "You don't have permission to order labs or enter results";

export const order = mutation({
  args: {
    leadId: v.id("leads"),
    testName: v.string(),
    labName: v.optional(v.string()),
    orderedBy: v.optional(v.string()),
    orderedOn: v.string(),
    dueOn: v.string(),
    notes: v.optional(v.string()),
    physicianOrderId: v.optional(v.id("physician_orders")),
    today: v.string(),
  },
  handler: async (ctx, args) => {
    const scope = await requireScope(ctx, args.leadId, "edit", EDIT_MESSAGE);
    const problem = validateOrder(args);
    if (problem) return fail("BAD_REQUEST", problem);
    if (args.physicianOrderId) {
      const po = await ctx.db.get("physician_orders", args.physicianOrderId);
      if (!po || po.leadId !== scope.lead._id) return fail("BAD_REQUEST", "That physician order isn't for this resident");
    }
    const testName = args.testName.trim();
    const id = await ctx.db.insert("lab_orders", {
      leadId: scope.lead._id, locationId: scope.locationId, testName,
      labName: clip(args.labName, LIMITS.labName), orderedBy: clip(args.orderedBy, LIMITS.orderedBy),
      orderedOn: args.orderedOn, dueOn: args.dueOn, notes: clip(args.notes, LIMITS.notes), physicianOrderId: args.physicianOrderId,
      status: "pending", queue: "pending", enteredByName: staffName(scope.user), enteredAt: new Date().toISOString(),
    });
    await logAction(ctx, {
      action: "create", resourceType: "lab_order", resourceId: id, resourceLabel: testName,
      description: `Ordered ${testName} for ${residentName(scope.lead)} (due ${args.dueOn})`, leadId: scope.lead._id,
    });
    return id;
  },
});

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return fail("UNAUTHENTICATED", "Please sign in");
    if (!(await can(ctx, user, "labs", "edit"))) return fail("FORBIDDEN", EDIT_MESSAGE);
    return await ctx.storage.generateUploadUrl();
  },
});

/** Enters the result. Abnormal results go to the review list and alert the nurses. */
export const recordResult = mutation({
  args: {
    id: v.id("lab_orders"),
    resultedOn: v.string(),
    components: v.array(componentInputValidator),
    summary: v.optional(v.string()),
    critical: v.optional(v.boolean()),
    storageId: v.optional(v.id("_storage")),
    fileName: v.optional(v.string()),
    today: v.string(),
  },
  handler: async (ctx, args) => {
    const { lab, scope } = await labFor(ctx, args.id, "edit", EDIT_MESSAGE);
    if (lab.status !== "pending") return fail("CONFLICT", lab.status === "cancelled" ? "This lab was cancelled" : "A result is already recorded");
    const dayProblem = validateResultDay(args.resultedOn, lab.orderedOn, args.today);
    if (dayProblem) return fail("BAD_REQUEST", dayProblem);
    const resolved = resolveComponents(args.components);
    if ("problem" in resolved) return fail("BAD_REQUEST", resolved.problem);
    const { components } = resolved;
    const critical = !!args.critical || components.some((c) => c.flag === "critical");
    const abnormal = critical || components.some((c) => c.flag !== "normal");
    await ctx.db.patch("lab_orders", lab._id, {
      status: "resulted", queue: abnormal ? "review" : "done", resultedOn: args.resultedOn, components,
      summary: clip(args.summary, LIMITS.summary), abnormal, critical,
      reportStorageId: args.storageId, reportFileName: clip(args.fileName, MAX_FILE_NAME), resultedByName: staffName(scope.user),
    });
    const summary = abnormalSummary(components);
    if (abnormal) {
      const updated = await ctx.db.get("lab_orders", lab._id);
      if (updated) await alertReviewers(ctx, scope.locationId, updated, scope.lead, summary);
    }
    await logAction(ctx, {
      action: "update", resourceType: "lab_order", resourceId: lab._id, resourceLabel: lab.testName,
      description: `Recorded ${lab.testName} result for ${residentName(scope.lead)}${abnormal ? ` (${critical ? "critical" : "abnormal"}${summary ? `: ${summary}` : ""})` : " (normal)"}`,
      leadId: scope.lead._id,
    });
    return { abnormal, critical };
  },
});

/** A nurse signs off an abnormal result, noting what was done. */
export const review = mutation({
  args: { id: v.id("lab_orders"), note: v.string(), providerNotified: v.boolean() },
  handler: async (ctx, args) => {
    const { lab, scope } = await labFor(ctx, args.id, "manage", "Only nursing, clinical or admin staff can review abnormal labs");
    if (lab.queue !== "review") return fail("CONFLICT", "This lab doesn't need a review");
    const note = args.note.trim();
    if (!note) return fail("BAD_REQUEST", "Note what was done, for example who was told and any new orders");
    if (note.length > LIMITS.reviewNote) return fail("BAD_REQUEST", "The note is too long");
    await ctx.db.patch("lab_orders", lab._id, {
      queue: "done", reviewedAt: new Date().toISOString(), reviewedByName: staffName(scope.user), reviewNote: note, providerNotified: args.providerNotified,
    });
    await logAction(ctx, {
      action: "update", resourceType: "lab_order", resourceId: lab._id, resourceLabel: lab.testName,
      description: `Reviewed abnormal ${lab.testName} for ${residentName(scope.lead)}${args.providerNotified ? " (provider notified)" : ""}`,
      leadId: scope.lead._id,
    });
    return null;
  },
});

export const cancel = mutation({
  args: { id: v.id("lab_orders"), reason: v.string() },
  handler: async (ctx, args) => {
    const { lab, scope } = await labFor(ctx, args.id, "edit", EDIT_MESSAGE);
    if (lab.status !== "pending") return fail("CONFLICT", "Only labs still waiting for a result can be cancelled");
    const reason = args.reason.trim();
    if (!reason) return fail("BAD_REQUEST", "Give a reason, for example \"Provider discontinued\"");
    if (reason.length > LIMITS.cancelReason) return fail("BAD_REQUEST", "The reason is too long");
    await ctx.db.patch("lab_orders", lab._id, { status: "cancelled", queue: "done", cancelReason: reason, cancelledByName: staffName(scope.user) });
    await logAction(ctx, {
      action: "update", resourceType: "lab_order", resourceId: lab._id, resourceLabel: lab.testName,
      description: `Cancelled ${lab.testName} for ${residentName(scope.lead)}: ${reason}`, leadId: scope.lead._id,
    });
    return null;
  },
});
