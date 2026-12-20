import { mutation, query } from "./_generated/server";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, canAccessLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import {
  DEFAULT_INTERVAL_DAYS, REVIEW_KINDS, WEIGHT_LOOKBACK_DAYS, addDaysToDate, describeWeightFlag,
  isValidDate, reviewStatus, weightStatus, type ReviewKind, type ReviewStatus, type WeightStatus,
} from "./clinicalReviewLogic.ts";
import { can } from "./permissionGuard.ts";

const MAX_WEIGHT_READINGS = 60;

export const reviewKindValidator = v.union(v.literal("reassessment"), v.literal("service_plan"));

export type ReviewSummary = {
  kind: ReviewKind;
  label: string;
  dueDate: string;
  intervalDays: number;
  lastCompletedDate: string | null;
  status: ReviewStatus;
};

export type ResidentClinicalStatus = {
  weight: WeightStatus;
  weightFlags: string[];
  reviews: ReviewSummary[];
};

/** Weight trend and review due dates for one resident. Bounded reads, safe to call per resident. */
export async function residentClinicalStatus(
  ctx: QueryCtx,
  leadId: Id<"leads">,
  today: string,
  nowMs: number,
): Promise<ResidentClinicalStatus> {
  const since = new Date(nowMs - WEIGHT_LOOKBACK_DAYS * 86_400_000).toISOString();
  const [vitals, reviewDocs] = await Promise.all([
    ctx.db.query("vitals")
      .withIndex("by_lead_and_recorded", (q) => q.eq("leadId", leadId).gte("recordedAt", since))
      .order("desc")
      .take(MAX_WEIGHT_READINGS),
    ctx.db.query("resident_reviews").withIndex("by_lead_and_kind", (q) => q.eq("leadId", leadId)).take(10),
  ]);
  const readings = vitals.flatMap((r) => (r.weight !== undefined ? [{ recordedAt: r.recordedAt, weight: r.weight }] : []));
  const weight = weightStatus(readings, nowMs);
  const latestWeight = weight.latest?.weight ?? 0;
  return {
    weight,
    weightFlags: weight.flags.map((f) => describeWeightFlag(f, latestWeight)),
    reviews: reviewDocs.map((r) => ({
      kind: r.kind,
      label: REVIEW_KINDS[r.kind],
      dueDate: r.dueDate,
      intervalDays: r.intervalDays,
      lastCompletedDate: r.lastCompletedDate ?? null,
      status: reviewStatus(r.dueDate, today),
    })),
  };
}

async function loadResident(ctx: QueryCtx | MutationCtx, leadId: Id<"leads">) {
  const user = await getCurrentUser(ctx);
  if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  // Only nurses and leadership schedule or sign off reviews
  if (!(await can(ctx, user, "clinical_reviews", "edit"))) {
    throw new ConvexError({ message: "Only clinical staff can manage reviews", code: "FORBIDDEN" });
  }
  const lead = await ctx.db.get(leadId);
  if (!lead) throw new ConvexError({ message: "Resident not found", code: "NOT_FOUND" });
  if (!canAccessLocation(user, lead.locationId)) {
    throw new ConvexError({ message: "This resident is at another community", code: "FORBIDDEN" });
  }
  return { user, lead };
}

function residentLabel(lead: Doc<"leads">) {
  return `${lead.firstName} ${lead.lastName}`.trim();
}

function checkDate(date: string) {
  if (!isValidDate(date)) throw new ConvexError({ message: "Date must be YYYY-MM-DD", code: "BAD_REQUEST" });
}

function checkInterval(days: number) {
  if (!Number.isInteger(days) || days < 7 || days > 730) {
    throw new ConvexError({ message: "Repeat every 7 to 730 days", code: "BAD_REQUEST" });
  }
}

async function findReview(ctx: QueryCtx, leadId: Id<"leads">, kind: ReviewKind) {
  return ctx.db.query("resident_reviews").withIndex("by_lead_and_kind", (q) => q.eq("leadId", leadId).eq("kind", kind)).first();
}

// ─── Queries ─────────────────────────────────────────────────────────────────

export const forResident = query({
  args: { leadId: v.id("leads"), today: v.string() },
  handler: async (ctx, args): Promise<(ResidentClinicalStatus & { canEdit: boolean }) | null> => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "clinical_reviews", "view"))) return null;
    const lead = await ctx.db.get(args.leadId);
    if (!lead || !canAccessLocation(user, lead.locationId)) return null;
    checkDate(args.today);
    const status = await residentClinicalStatus(ctx, args.leadId, args.today, Date.now());
    return { ...status, canEdit: await can(ctx, user, "clinical_reviews", "edit") };
  },
});

// ─── Mutations ───────────────────────────────────────────────────────────────

/** Set (or change) the next due date and repeat interval for a review. */
export const schedule = mutation({
  args: { leadId: v.id("leads"), kind: reviewKindValidator, dueDate: v.string(), intervalDays: v.number() },
  handler: async (ctx, args) => {
    const { user, lead } = await loadResident(ctx, args.leadId);
    checkDate(args.dueDate);
    checkInterval(args.intervalDays);
    const existing = await findReview(ctx, args.leadId, args.kind);
    const fields = { dueDate: args.dueDate, intervalDays: args.intervalDays, updatedBy: user._id };
    if (existing) {
      await ctx.db.patch(existing._id, fields);
    } else {
      await ctx.db.insert("resident_reviews", { leadId: args.leadId, locationId: lead.locationId, kind: args.kind, ...fields });
    }
    await logAction(ctx, {
      action: "resident_review.scheduled",
      resourceType: "resident_review",
      resourceLabel: `${REVIEW_KINDS[args.kind]} · ${residentLabel(lead)}`,
      before: existing ? { dueDate: existing.dueDate, intervalDays: existing.intervalDays } : undefined,
      after: { dueDate: args.dueDate, intervalDays: args.intervalDays },
      description: `${REVIEW_KINDS[args.kind]} for ${residentLabel(lead)} due ${args.dueDate}`,
      leadId: args.leadId,
    });
    return null;
  },
});

/** Mark the review done; the next one is scheduled from the completion date. */
export const complete = mutation({
  args: { leadId: v.id("leads"), kind: reviewKindValidator, completedDate: v.string() },
  handler: async (ctx, args) => {
    const { user, lead } = await loadResident(ctx, args.leadId);
    checkDate(args.completedDate);
    const existing = await findReview(ctx, args.leadId, args.kind);
    const intervalDays = existing?.intervalDays ?? DEFAULT_INTERVAL_DAYS;
    const dueDate = addDaysToDate(args.completedDate, intervalDays);
    const fields = { dueDate, intervalDays, lastCompletedDate: args.completedDate, lastCompletedBy: user._id, updatedBy: user._id };
    if (existing) {
      await ctx.db.patch(existing._id, fields);
    } else {
      await ctx.db.insert("resident_reviews", { leadId: args.leadId, locationId: lead.locationId, kind: args.kind, ...fields });
    }
    await logAction(ctx, {
      action: "resident_review.completed",
      resourceType: "resident_review",
      resourceLabel: `${REVIEW_KINDS[args.kind]} · ${residentLabel(lead)}`,
      after: { completedDate: args.completedDate, nextDue: dueDate },
      description: `${REVIEW_KINDS[args.kind]} completed for ${residentLabel(lead)}; next due ${dueDate}`,
      leadId: args.leadId,
    });
    return { nextDue: dueDate };
  },
});
