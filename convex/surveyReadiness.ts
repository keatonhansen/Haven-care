import { v } from "convex/values";
import { type QueryCtx } from "./_generated/server";
import { query } from "./residentServer";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";
import { can } from "./permissionGuard.ts";
import { isValidDate } from "./clinicalReviewLogic.ts";
import { assessmentDue } from "./stateAssessmentLogic.ts";
import { planDue, noticeDeadline } from "./servicePlanLogic.ts";
import { cosignDeadline, medReviewDue } from "./medOversightLogic.ts";
import { communityStaff, cprCoverage, needsSecureHours, staffReadinessInput } from "./staffReadinessData.ts";
import { cprCoverageItems, staffReadinessItems } from "./staffReadinessLogic.ts";
import {
  fromDue, drillItems, hourDeadlineStatus, readinessScore, sortItems,
  type AreaScore, type ReadinessItem,
} from "./surveyReadinessLogic.ts";

// Bounds for one community; each is far above a single Utah AL community's size
const MAX_RESIDENTS = 300;
const MAX_STAFF = 400;
const MAX_PENDING_COSIGNS = 1000;
/** Upcoming days of scheduled shifts checked for 24/7 CPR coverage */
export const CPR_LOOKAHEAD_DAYS = 14;

export type Readiness = {
  score: number;
  areas: AreaScore[];
  items: ReadinessItem[];
};

const nameOf = (l: Doc<"leads">) => `${l.firstName} ${l.lastName}`;
const profile = (id: Id<"leads">, tab: string) => `/leads/${id}?tab=${tab}`;

async function residentItems(ctx: QueryCtx, lead: Doc<"leads">, today: string, nowMs: number): Promise<ReadinessItem[]> {
  const name = nameOf(lead);
  const [assessments, plans, review, changes, medReview] = await Promise.all([
    ctx.db.query("state_assessments").withIndex("by_lead_and_date", (q) => q.eq("leadId", lead._id)).order("desc").take(20),
    ctx.db.query("service_plans").withIndex("by_lead_and_date", (q) => q.eq("leadId", lead._id)).order("desc").take(20),
    ctx.db.query("resident_reviews").withIndex("by_lead_and_kind", (q) => q.eq("leadId", lead._id).eq("kind", "service_plan")).first(),
    ctx.db.query("significant_changes").withIndex("by_lead_and_observed", (q) => q.eq("leadId", lead._id)).order("desc").take(20),
    ctx.db.query("med_reviews").withIndex("by_lead_and_date", (q) => q.eq("leadId", lead._id)).order("desc").first(),
  ]);
  const moveInDate = lead.moveInDate ?? null;
  const out: ReadinessItem[] = [];

  const a = assessmentDue({ moveInDate, latestSignedDate: assessments.find((x) => x.status === "signed")?.assessmentDate ?? null, today });
  out.push({ key: `assess:${lead._id}`, area: "assessments", owner: "nursing", title: `${name} · RN assessment`, detail: a.detail,
    status: fromDue(a.status), dueDate: a.dueDate, link: profile(lead._id, "assessments") });

  // Service plans and med reviews only start once the resident lives here
  if (lead.stage === "moved_in") {
    const lastSigned = plans.find((p) => p.status === "signed");
    const p = planDue({ moveInDate, lastSignedDate: lastSigned?.planDate ?? null, reviewDueDate: lastSigned ? review?.dueDate ?? null : null, today });
    out.push({ key: `plan:${lead._id}`, area: "service_plans", owner: "admin", title: `${name} · Service plan`, detail: p.detail,
      status: fromDue(p.status), dueDate: p.dueDate, link: profile(lead._id, "service_plan") });

    const m = medReviewDue({ moveInDate, lastReviewDate: medReview?.reviewDate ?? null, today });
    out.push({ key: `medreview:${lead._id}`, area: "med_review", owner: "nursing", title: `${name} · Medication regimen review`,
      detail: medReview ? `${m.detail}, last by ${medReview.reviewerName}` : m.detail,
      status: fromDue(m.status), dueDate: m.dueDate, link: profile(lead._id, "medications") });
  }

  for (const c of changes) {
    if (c.notifiedAt) continue;
    const deadline = noticeDeadline(c.observedAt);
    out.push({ key: `notice:${c._id}`, area: "family_notice", owner: "nursing", title: `${name} · Family notice`,
      detail: `Significant change: ${c.change}`, status: hourDeadlineStatus(deadline, nowMs), dueDate: deadline.slice(0, 10),
      link: profile(lead._id, "service_plan") });
  }
  return out;
}

async function staffReadiness(ctx: QueryCtx, locationId: Id<"locations">, today: string): Promise<ReadinessItem[]> {
  const year = Number(today.slice(0, 4));
  const [location, users] = await Promise.all([ctx.db.get("locations", locationId), communityStaff(ctx, locationId, MAX_STAFF)]);
  const secure = needsSecureHours(location);
  const inputs = await Promise.all(users.filter((u) => u.name).map((u) => staffReadinessInput(ctx, u, year, today, secure)));
  return inputs.flatMap((i) => staffReadinessItems(i, today));
}

async function cprItems(ctx: QueryCtx, locationId: Id<"locations">, today: string): Promise<ReadinessItem[]> {
  const c = await cprCoverage(ctx, locationId, today, CPR_LOOKAHEAD_DAYS);
  return cprCoverageItems(c.gaps, c.shiftCount, c.through);
}

/** Utah survey readiness for one community: score, breakdown and every due item with a link to fix it. */
export const get = query({
  args: { locationId: v.optional(v.id("locations")), today: v.string() },
  handler: async (ctx, args): Promise<Readiness | null> => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "compliance", "edit"))) return null;
    if (!isValidDate(args.today)) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return null;
    const nowMs = Date.now();
    const year = Number(args.today.slice(0, 4));

    const [movedIn, approved, pendingCosigns, drills, staff, cpr] = await Promise.all([
      ctx.db.query("leads").withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "moved_in")).take(MAX_RESIDENTS),
      ctx.db.query("leads").withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "approved")).take(MAX_RESIDENTS),
      ctx.db.query("med_cosigns").withIndex("by_status_and_entered", (q) => q.eq("status", "pending")).take(MAX_PENDING_COSIGNS),
      ctx.db.query("fire_drills").withIndex("by_location_and_date", (q) => q.eq("locationId", locationId).gte("drillDate", `${year - 1}-01-01`)).take(500),
      staffReadiness(ctx, locationId, args.today),
      cprItems(ctx, locationId, args.today),
    ]);
    // Pre-admission assessments only matter for approved residents with a move-in date set
    const residents = [...movedIn, ...approved.filter((l) => l.moveInDate)];
    const perResident = await Promise.all(residents.map((l) => residentItems(ctx, l, args.today, nowMs)));
    const names = new Map(residents.map((l) => [l._id, nameOf(l)]));

    const cosignItems: ReadinessItem[] = pendingCosigns.filter((c) => c.locationId === locationId).map((c) => {
      const deadline = cosignDeadline(c.enteredAt);
      return {
        key: `cosign:${c._id}`, area: "med_cosign", owner: "nursing",
        title: `${names.get(c.leadId) ?? "Resident"} · ${c.medName}`, detail: `Licensed co-sign of ${c.action} medication`,
        status: hourDeadlineStatus(deadline, nowMs), dueDate: deadline.slice(0, 10), link: "/med-safety?tab=cosign",
      };
    });

    const items = sortItems([
      ...perResident.flat(),
      ...cosignItems,
      ...drillItems(drills.map((d) => ({ drillType: d.drillType, drillDate: d.drillDate.slice(0, 10), shift: d.shift })), args.today),
      ...staff,
      ...cpr,
    ]);
    return { ...readinessScore(items), items };
  },
});
