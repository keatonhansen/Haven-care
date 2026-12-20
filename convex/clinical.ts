import { query } from "./_generated/server";
import { ConvexError } from "convex/values";
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, isCorporate, canAccessLocation } from "./locationScope.ts";
import { NORMAL_RANGES, isOutOfRange } from "./vitals.ts";
import { REPEAT_FALL_WINDOW_DAYS, daysAgo, repeatFallers } from "./incidentLogic.ts";
import { residentClinicalStatus } from "./clinicalReviews.ts";
import { can } from "./permissionGuard.ts";


const VITAL_KEYS = ["weight", "systolic", "diastolic", "pulse", "oxygenSat", "glucose", "temperature"] as const;

type ResidentClinicalFlag = {
  leadId: Id<"leads">;
  residentName: string;
  unitNumber: string | null;
  careLevel: string | null;
  // Assessments
  overdueAssessments: number;
  // Care plans
  carePlansDueForReview: number;
  activeCarePlans: number;
  // Vitals
  hasOutOfRangeVitals: boolean;
  lastVitalsRecordedAt: string | null;
  daysSinceLastVitals: number | null;
  // Falls in the last 90 days (repeat fallers need a care plan review)
  recentFalls: number;
  // Weight loss (5% / 30 days or 10% / 180 days) and monthly weigh-ins
  weightFlags: string[];
  weighDue: boolean;
  // Reassessment / service plan reviews past due or coming up
  reviews: { label: string; dueDate: string; status: "overdue" | "due_soon" }[];
};

/**
 * Facility-wide clinical overview for nursing/clinical staff: surfaces residents who
 * need attention (overdue assessments, care plans due for review, out-of-range vitals,
 * or vitals that haven't been recorded recently) without opening each profile individually.
 */
export const getFacilityOverview = query({
  args: {},
  handler: async (ctx): Promise<{
    residents: ResidentClinicalFlag[];
    summary: {
      totalResidents: number;
      overdueAssessments: number;
      carePlansDueForReview: number;
      residentsWithOutOfRangeVitals: number;
      residentsMissingRecentVitals: number;
      repeatFallers: number;
      residentsWithWeightLoss: number;
      reviewsOverdue: number;
    };
  } | null> => {
    const user = await getCurrentUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    if (!(await can(ctx, user, "clinical_dashboard", "view"))) return null;

    const today = new Date().toISOString().slice(0, 10);

    const allLeads = await ctx.db.query("leads").collect();
    const residents = allLeads.filter(
      (l): l is Doc<"leads"> =>
        l.stage === "moved_in" && (isCorporate(user) || canAccessLocation(user, l.locationId)),
    );

    const results: ResidentClinicalFlag[] = [];
    let overdueAssessmentsTotal = 0;
    let carePlansDueTotal = 0;
    let outOfRangeCount = 0;
    let missingRecentCount = 0;

    const recentFalls = await ctx.db
      .query("incidents")
      .withIndex("by_type_and_date", (q) =>
        q.eq("incidentType", "fall").gte("incidentDate", daysAgo(REPEAT_FALL_WINDOW_DAYS)),
      )
      .take(2000);
    const fallers = repeatFallers(recentFalls);
    let repeatFallerCount = 0;
    let weightLossCount = 0;
    let reviewsOverdueCount = 0;
    const nowMs = Date.now();

    for (const resident of residents) {
      const [assessments, carePlans, latestVitals, status] = await Promise.all([
        ctx.db
          .query("assessments")
          .withIndex("by_lead", (q) => q.eq("leadId", resident._id))
          .collect(),
        ctx.db
          .query("care_plans")
          .withIndex("by_lead_and_status", (q) => q.eq("leadId", resident._id).eq("status", "active"))
          .collect(),
        ctx.db
          .query("vitals")
          .withIndex("by_lead_and_recorded", (q) => q.eq("leadId", resident._id))
          .order("desc")
          .first(),
        residentClinicalStatus(ctx, resident._id, today, nowMs),
      ]);

      const overdueAssessments = assessments.filter(
        (a) => a.status !== "completed" && a.scheduledDate && a.scheduledDate < today,
      ).length;

      const carePlansDueForReview = carePlans.filter(
        (p) => p.reviewDate && p.reviewDate < today,
      ).length;

      let hasOutOfRangeVitals = false;
      let daysSinceLastVitals: number | null = null;
      if (latestVitals) {
        for (const key of VITAL_KEYS) {
          const value = latestVitals[key];
          if (value !== undefined && isOutOfRange(key, value)) {
            hasOutOfRangeVitals = true;
            break;
          }
        }
        daysSinceLastVitals = Math.floor(
          (Date.now() - new Date(latestVitals.recordedAt).getTime()) / 86400000,
        );
      }
      const missingRecentVitals = daysSinceLastVitals === null || daysSinceLastVitals > 7;

      overdueAssessmentsTotal += overdueAssessments;
      carePlansDueTotal += carePlansDueForReview;
      if (hasOutOfRangeVitals) outOfRangeCount++;
      if (missingRecentVitals) missingRecentCount++;
      const fallCount = fallers.get(resident._id) ?? 0;
      if (fallCount > 0) repeatFallerCount++;
      const reviews = status.reviews.flatMap((r) =>
        r.status === "ok" ? [] : [{ label: r.label, dueDate: r.dueDate, status: r.status }],
      );
      const overdueReviews = reviews.filter((r) => r.status === "overdue").length;
      if (status.weightFlags.length > 0) weightLossCount++;
      reviewsOverdueCount += overdueReviews;

      if (
        overdueAssessments > 0 || carePlansDueForReview > 0 || hasOutOfRangeVitals || missingRecentVitals ||
        fallCount > 0 || status.weightFlags.length > 0 || reviews.length > 0
      ) {
        results.push({
          leadId: resident._id,
          residentName: `${resident.firstName} ${resident.lastName}`,
          unitNumber: resident.unitNumber ?? null,
          careLevel: resident.careLevel ?? null,
          overdueAssessments,
          carePlansDueForReview,
          activeCarePlans: carePlans.length,
          hasOutOfRangeVitals,
          lastVitalsRecordedAt: latestVitals?.recordedAt ?? null,
          daysSinceLastVitals,
          recentFalls: fallCount,
          weightFlags: status.weightFlags,
          weighDue: status.weight.weighDue,
          reviews,
        });
      }
    }

    // Sort: out-of-range vitals, weight loss, repeat fallers, overdue reviews, then assessments and care plans
    const overdueCount = (r: ResidentClinicalFlag) => r.reviews.filter((x) => x.status === "overdue").length;
    results.sort((a, b) => {
      if (a.hasOutOfRangeVitals !== b.hasOutOfRangeVitals) return a.hasOutOfRangeVitals ? -1 : 1;
      if (a.weightFlags.length !== b.weightFlags.length) return b.weightFlags.length - a.weightFlags.length;
      if (a.recentFalls !== b.recentFalls) return b.recentFalls - a.recentFalls;
      if (overdueCount(a) !== overdueCount(b)) return overdueCount(b) - overdueCount(a);
      if (a.overdueAssessments !== b.overdueAssessments) return b.overdueAssessments - a.overdueAssessments;
      return b.carePlansDueForReview - a.carePlansDueForReview;
    });

    return {
      residents: results,
      summary: {
        totalResidents: residents.length,
        overdueAssessments: overdueAssessmentsTotal,
        carePlansDueForReview: carePlansDueTotal,
        residentsWithOutOfRangeVitals: outOfRangeCount,
        residentsMissingRecentVitals: missingRecentCount,
        repeatFallers: repeatFallerCount,
        residentsWithWeightLoss: weightLossCount,
        reviewsOverdue: reviewsOverdueCount,
      },
    };
  },
});
