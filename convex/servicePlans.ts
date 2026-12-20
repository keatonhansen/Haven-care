import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, canAccessLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { addDaysToDate, isValidDate } from "./clinicalReviewLogic.ts";
import {
  MAX_PLAN_ITEMS, PLAN_REVIEW_DAYS, changeFollowUp, isClosed, planDue, planMissing,
  type FollowUp, type PlanDue, type PlanItem,
} from "./servicePlanLogic.ts";

import type { Level } from "./permissionsLogic.ts";
import { can } from "./permissionGuard.ts";

/** A permission level on service_plans, or a fixed set of roles (RN sign-off is license-based). */
type Gate = Level | ReadonlySet<string>;
const RN_ROLES = new Set(["nursing", "clinical", "corporate"]);
const MAX_HISTORY = 30;
const MAX_TEXT = 2000;
/** A logged change brings the reassessment and plan review due within this many days. */
export const CHANGE_FOLLOW_UP_DAYS = 7;

const itemValidator = v.object({
  key: v.string(),
  service: v.string(),
  provider: v.string(),
  method: v.string(),
  frequency: v.string(),
  changeReason: v.optional(v.string()),
  discontinued: v.optional(v.boolean()),
});

function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

async function passes(ctx: QueryCtx, user: Doc<"users">, gate: Gate): Promise<boolean> {
  if (typeof gate === "string") return can(ctx, user, "service_plans", gate);
  return !!user.role && gate.has(user.role);
}

// "edit" = anyone on the floor (view / log changes); "manage" = draft and sign the plan as service coordinator
async function requireResident(ctx: QueryCtx, leadId: Id<"leads">, gate: Gate) {
  const user = await getCurrentUser(ctx);
  if (!user) fail("UNAUTHENTICATED", "Not signed in");
  if (!(await passes(ctx, user, gate))) fail("FORBIDDEN", "You don't have permission to do this");
  const lead = await ctx.db.get(leadId);
  if (!lead) fail("NOT_FOUND", "Resident not found");
  if (!canAccessLocation(user, lead.locationId)) fail("FORBIDDEN", "This resident is at another community");
  return { user, lead };
}

const residentName = (lead: Doc<"leads">) => `${lead.firstName} ${lead.lastName}`.trim();
const clip = (s: string) => s.slice(0, MAX_TEXT);

function cleanItems(items: PlanItem[]): PlanItem[] {
  if (items.length > MAX_PLAN_ITEMS) fail("BAD_REQUEST", `A plan can have up to ${MAX_PLAN_ITEMS} services`);
  const keys = new Set<string>();
  return items.map((i) => {
    if (!i.key || keys.has(i.key)) fail("BAD_REQUEST", "Each service needs a unique key");
    keys.add(i.key);
    return {
      key: i.key.slice(0, 40),
      service: clip(i.service),
      provider: clip(i.provider),
      method: clip(i.method),
      frequency: clip(i.frequency),
      changeReason: i.changeReason?.trim() ? clip(i.changeReason) : undefined,
      discontinued: i.discontinued || undefined,
    };
  });
}

async function plansFor(ctx: QueryCtx, leadId: Id<"leads">) {
  return ctx.db.query("service_plans").withIndex("by_lead_and_date", (q) => q.eq("leadId", leadId)).order("desc").take(MAX_HISTORY);
}

/** The latest signed plan's services (carried forward minus anything already stopped). */
function previousItems(rows: Doc<"service_plans">[], excludeId?: Id<"service_plans">): PlanItem[] | null {
  const signed = rows.find((r) => r.status === "signed" && r._id !== excludeId);
  return signed ? signed.items : null;
}

async function findReview(ctx: QueryCtx, leadId: Id<"leads">, kind: "reassessment" | "service_plan") {
  return ctx.db.query("resident_reviews").withIndex("by_lead_and_kind", (q) => q.eq("leadId", leadId).eq("kind", kind)).first();
}

/** Bring a review due date forward (never push it back). */
export async function pullReviewForward(ctx: MutationCtx, lead: Doc<"leads">, kind: "reassessment" | "service_plan", dueDate: string, userId: Id<"users">) {
  const review = await findReview(ctx, lead._id, kind);
  if (review) {
    if (dueDate < review.dueDate) await ctx.db.patch(review._id, { dueDate, updatedBy: userId });
  } else {
    await ctx.db.insert("resident_reviews", { leadId: lead._id, locationId: lead.locationId, kind, dueDate, intervalDays: PLAN_REVIEW_DAYS, updatedBy: userId });
  }
}

// ─── Queries ─────────────────────────────────────────────────────────────────

export type ChangeRow = Doc<"significant_changes"> & { followUp: FollowUp; closed: boolean; notifiedByName: string | null };

export const forResident = query({
  args: { leadId: v.id("leads"), today: v.string() },
  handler: async (ctx, args): Promise<{
    plans: Doc<"service_plans">[];
    due: PlanDue;
    changes: ChangeRow[];
    residentName: string;
    moveInDate: string | null;
    roomNumber: string | null;
    responsibleParty: { name: string | null; phone: string | null; relationship: string | null };
    canPlan: boolean;
    canLog: boolean;
    canRnSign: boolean;
  } | null> => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "service_plans", "edit"))) return null;
    const lead = await ctx.db.get(args.leadId);
    if (!lead || !canAccessLocation(user, lead.locationId)) return null;
    if (!isValidDate(args.today)) fail("BAD_REQUEST", "Date must be YYYY-MM-DD");

    const [plans, changes, review, assessments] = await Promise.all([
      plansFor(ctx, args.leadId),
      ctx.db.query("significant_changes").withIndex("by_lead_and_observed", (q) => q.eq("leadId", args.leadId)).order("desc").take(MAX_HISTORY),
      findReview(ctx, args.leadId, "service_plan"),
      ctx.db.query("state_assessments").withIndex("by_lead_and_date", (q) => q.eq("leadId", args.leadId)).order("desc").take(40),
    ]);
    const lastSigned = plans.find((p) => p.status === "signed");
    const changeAssessDates = assessments.filter((a) => a.status === "signed" && a.assessmentType === "significant_change").map((a) => a.assessmentDate);
    const signedPlanDates = plans.filter((p) => p.status === "signed").map((p) => p.planDate);

    return {
      plans,
      due: planDue({ moveInDate: lead.moveInDate ?? null, lastSignedDate: lastSigned?.planDate ?? null, reviewDueDate: lastSigned ? review?.dueDate ?? null : null, today: args.today }),
      changes: await Promise.all(changes.map(async (c) => {
        const followUp = changeFollowUp(c.observedDate, changeAssessDates, signedPlanDates);
        const notifiedByName = c.notifiedBy ? (await ctx.db.get(c.notifiedBy))?.name ?? null : null;
        return { ...c, followUp, notifiedByName, closed: isClosed({ notifiedAt: c.notifiedAt ?? null, rnSignedAt: c.rnSignedAt ?? null }, followUp) };
      })),
      moveInDate: lead.stage === "moved_in" ? lead.moveInDate ?? null : null,
      residentName: residentName(lead),
      roomNumber: lead.unitNumber ?? null,
      responsibleParty: { name: lead.poaName ?? null, phone: lead.poaPhone ?? null, relationship: lead.poaRelationship ?? null },
      canPlan: await can(ctx, user, "service_plans", "manage"),
      canLog: true, // already passed the "edit" check above
      canRnSign: !!user.role && RN_ROLES.has(user.role),
    };
  },
});

// ─── Service plan mutations ──────────────────────────────────────────────────

/** Start a plan. Revisions copy the last signed plan so only changes need a reason. */
export const createPlan = mutation({
  args: { leadId: v.id("leads"), planDate: v.string() },
  handler: async (ctx, args): Promise<Id<"service_plans">> => {
    const { user, lead } = await requireResident(ctx, args.leadId, "manage");
    if (!isValidDate(args.planDate)) fail("BAD_REQUEST", "Plan date must be YYYY-MM-DD");
    const rows = await plansFor(ctx, args.leadId);
    if (rows.some((r) => r.status === "draft")) fail("CONFLICT", "Finish or delete the open draft first");
    const prior = previousItems(rows);
    const items = (prior ?? []).filter((i) => !i.discontinued).map((i) => ({ ...i, changeReason: undefined }));
    const id = await ctx.db.insert("service_plans", {
      leadId: args.leadId, locationId: lead.locationId, planDate: args.planDate, status: "draft", items, createdBy: user._id,
    });
    await logAction(ctx, {
      action: "service_plan.created", resourceType: "service_plan", resourceId: id,
      resourceLabel: `Service plan · ${residentName(lead)}`,
      description: `Started ${prior ? "a revised" : "the initial"} service plan for ${residentName(lead)}`,
      leadId: args.leadId,
    });
    return id;
  },
});

async function requireDraftPlan(ctx: MutationCtx, id: Id<"service_plans">) {
  const plan = await ctx.db.get(id);
  if (!plan) fail("NOT_FOUND", "Service plan not found");
  const { user, lead } = await requireResident(ctx, plan.leadId, "manage");
  if (plan.status === "signed") fail("CONFLICT", "Signed plans can't be changed. Start a revision instead.");
  return { user, lead, plan };
}

export const savePlan = mutation({
  args: { id: v.id("service_plans"), planDate: v.string(), items: v.array(itemValidator) },
  handler: async (ctx, args) => {
    const { user, plan } = await requireDraftPlan(ctx, args.id);
    if (!isValidDate(args.planDate)) fail("BAD_REQUEST", "Plan date must be YYYY-MM-DD");
    const items = cleanItems(args.items);
    await ctx.db.patch(plan._id, { planDate: args.planDate, items, updatedBy: user._id });
    return { missing: planMissing(previousItems(await plansFor(ctx, plan.leadId), plan._id), items) };
  },
});

export const signPlan = mutation({
  args: { id: v.id("service_plans"), coordinatorName: v.string() },
  handler: async (ctx, args) => {
    const { user, lead, plan } = await requireDraftPlan(ctx, args.id);
    const name = args.coordinatorName.trim();
    if (!name) fail("BAD_REQUEST", "Type your full name to sign");
    const missing = planMissing(previousItems(await plansFor(ctx, plan.leadId), plan._id), plan.items);
    if (missing.length > 0) fail("BAD_REQUEST", `Complete before signing: ${missing.join("; ")}`);
    await ctx.db.patch(plan._id, { status: "signed", coordinatorName: name, signedAt: new Date().toISOString(), signedBy: user._id, updatedBy: user._id });

    // Keep the service plan review reminder (alerts, handoff, clinical board) in step
    const review = await findReview(ctx, plan.leadId, "service_plan");
    const intervalDays = review?.intervalDays ?? PLAN_REVIEW_DAYS;
    const nextDue = addDaysToDate(plan.planDate, intervalDays);
    const fields = { dueDate: nextDue, intervalDays, lastCompletedDate: plan.planDate, lastCompletedBy: user._id, updatedBy: user._id };
    if (review) await ctx.db.patch(review._id, fields);
    else await ctx.db.insert("resident_reviews", { leadId: plan.leadId, locationId: lead.locationId, kind: "service_plan", ...fields });

    await logAction(ctx, {
      action: "service_plan.signed", resourceType: "service_plan", resourceId: plan._id,
      resourceLabel: `Service plan · ${residentName(lead)}`,
      after: { coordinatorName: name, services: plan.items.filter((i) => !i.discontinued).length, nextDue },
      description: `${name} signed the service plan for ${residentName(lead)}; next review ${nextDue}`,
      leadId: plan.leadId,
    });
    return { nextDue };
  },
});

export const removePlanDraft = mutation({
  args: { id: v.id("service_plans") },
  handler: async (ctx, args) => {
    const { lead, plan } = await requireDraftPlan(ctx, args.id);
    await ctx.db.delete(plan._id);
    await logAction(ctx, {
      action: "service_plan.deleted", resourceType: "service_plan", resourceId: plan._id,
      resourceLabel: `Service plan · ${residentName(lead)}`,
      description: `Deleted draft service plan for ${residentName(lead)}`, leadId: plan.leadId,
    });
    return null;
  },
});

// ─── Significant change log ──────────────────────────────────────────────────

export const logChange = mutation({
  args: {
    leadId: v.id("leads"),
    observedAt: v.string(),
    observedDate: v.string(),
    change: v.string(),
    intervention: v.string(),
    staffName: v.string(),
    staffPosition: v.string(),
  },
  handler: async (ctx, args): Promise<Id<"significant_changes">> => {
    const { user, lead } = await requireResident(ctx, args.leadId, "edit");
    const observedMs = new Date(args.observedAt).getTime();
    if (Number.isNaN(observedMs)) fail("BAD_REQUEST", "Pick when the change was noticed");
    if (observedMs > Date.now() + 5 * 60_000) fail("BAD_REQUEST", "The change can't be in the future");
    if (!isValidDate(args.observedDate)) fail("BAD_REQUEST", "Date must be YYYY-MM-DD");
    const change = args.change.trim();
    const intervention = args.intervention.trim();
    if (!change) fail("BAD_REQUEST", "Describe the change or concern");
    if (!intervention) fail("BAD_REQUEST", "Describe the intervention");
    if (!args.staffName.trim() || !args.staffPosition.trim()) fail("BAD_REQUEST", "Add the staff name and position");

    const id = await ctx.db.insert("significant_changes", {
      leadId: args.leadId, locationId: lead.locationId,
      observedAt: new Date(observedMs).toISOString(), observedDate: args.observedDate,
      change: clip(change), intervention: clip(intervention),
      staffName: clip(args.staffName.trim()), staffPosition: clip(args.staffPosition.trim()),
      reportedBy: user._id,
    });

    // A significant change prompts a reassessment and a plan update
    const followUpDue = addDaysToDate(args.observedDate, CHANGE_FOLLOW_UP_DAYS);
    await pullReviewForward(ctx, lead, "reassessment", followUpDue, user._id);
    await pullReviewForward(ctx, lead, "service_plan", followUpDue, user._id);

    await logAction(ctx, {
      action: "significant_change.logged", resourceType: "significant_change", resourceId: id,
      resourceLabel: `Significant change · ${residentName(lead)}`,
      after: { change, intervention, followUpDue },
      description: `Significant change logged for ${residentName(lead)}: ${change.slice(0, 120)}`,
      leadId: args.leadId,
    });
    return id;
  },
});

async function requireChange(ctx: MutationCtx, id: Id<"significant_changes">, gate: Gate) {
  const row = await ctx.db.get(id);
  if (!row) fail("NOT_FOUND", "Change not found");
  const { user, lead } = await requireResident(ctx, row.leadId, gate);
  return { user, lead, row };
}

export const recordNotice = mutation({
  args: {
    id: v.id("significant_changes"),
    notifiedAt: v.string(),
    notifiedName: v.string(),
    notifiedMethod: v.union(v.literal("phone"), v.literal("in_person"), v.literal("email"), v.literal("text")),
  },
  handler: async (ctx, args) => {
    const { user, lead, row } = await requireChange(ctx, args.id, "edit");
    if (row.notifiedAt) fail("CONFLICT", "The responsible party notice is already recorded");
    const ms = new Date(args.notifiedAt).getTime();
    if (Number.isNaN(ms)) fail("BAD_REQUEST", "Pick when they were told");
    if (ms > Date.now() + 5 * 60_000) fail("BAD_REQUEST", "The notice can't be in the future");
    if (ms < new Date(row.observedAt).getTime()) fail("BAD_REQUEST", "The notice can't be before the change");
    const name = args.notifiedName.trim();
    if (!name) fail("BAD_REQUEST", "Who was told?");
    const notifiedAt = new Date(ms).toISOString();
    await ctx.db.patch(row._id, { notifiedAt, notifiedName: clip(name), notifiedMethod: args.notifiedMethod, notifiedBy: user._id });
    await logAction(ctx, {
      action: "significant_change.notified", resourceType: "significant_change", resourceId: row._id,
      resourceLabel: `Significant change · ${residentName(lead)}`,
      after: { notifiedAt, notifiedName: name, notifiedMethod: args.notifiedMethod },
      description: `${name} notified of the significant change for ${residentName(lead)}`,
      leadId: row.leadId,
    });
    return null;
  },
});

export const rnSign = mutation({
  args: { id: v.id("significant_changes"), rnName: v.string() },
  handler: async (ctx, args) => {
    const { user, lead, row } = await requireChange(ctx, args.id, RN_ROLES);
    if (row.rnSignedAt) fail("CONFLICT", "Already signed by the RN");
    const name = args.rnName.trim();
    if (!name) fail("BAD_REQUEST", "Type your full name to sign");
    await ctx.db.patch(row._id, { rnName: clip(name), rnSignedAt: new Date().toISOString(), rnSignedBy: user._id });
    await logAction(ctx, {
      action: "significant_change.rn_signed", resourceType: "significant_change", resourceId: row._id,
      resourceLabel: `Significant change · ${residentName(lead)}`,
      description: `${name} (RN) signed the significant change entry for ${residentName(lead)}`,
      leadId: row.leadId,
    });
    return null;
  },
});
