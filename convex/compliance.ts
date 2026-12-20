import { query } from "./_generated/server";
import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { getCurrentUser, isCorporate } from "./locationScope.ts";
import { isOmbudsmanLate } from "./dischargeLogic.ts";
import { approvalStale } from "./diningLogic.ts";
import { consultRows } from "./dietConsults.ts";
import { buildingStatus } from "./building.ts";
import { INSPECTION_POLICY_DAYS, WATER_MAX_F, WATER_MIN_F, WATER_POLICY_DAYS, isLate, missingShifts, previousQuarter } from "./buildingLogic.ts";

// Compliance dashboard overview - aggregates compliance-relevant data
export const getDashboard = query({
  args: {
    // Corporate can optionally filter down to a single location. Ignored for location staff.
    locationId: v.optional(v.id("locations")),
  },
  handler: async (ctx, args): Promise<{
    documentCompliance: {
      totalResidents: number;
      residentsWithMissingDocs: number;
      totalMissingDocs: number;
      totalUnsignedDocs: number;
      residentBreakdown: Array<{
        leadId: string;
        residentName: string;
        missingDocs: number;
        unsignedDocs: number;
        stage: string;
      }>;
    };
    incidentSummary: {
      openIncidents: number;
      criticalIncidents: number;
      unreviewedIncidents: number;
      incidentsByType: Record<string, number>;
      recentIncidents: Array<{
        id: string;
        residentName: string;
        incidentType: string;
        severity: string;
        status: string;
        incidentDate: string;
      }>;
    };
    assessmentCompliance: {
      overdueAssessments: number;
      pendingAssessments: number;
      assessmentsDueThisWeek: number;
      residentsMissingAssessments: number;
    };
    taskCompliance: {
      overdueTasks: number;
      urgentOpenTasks: number;
    };
    surveyReadiness: {
      score: number;
      checks: Array<{ label: string; passed: boolean; detail: string }>;
    };
  }> => {
    const user = await getCurrentUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });

    // Effective location to scope this dashboard to. Corporate sees everything unless
    // they pick a single location; everyone else is locked to their own location.
    const effectiveLocationId = isCorporate(user) ? args.locationId : user.locationId;
    if (!isCorporate(user) && !effectiveLocationId) {
      // Location staff with no assigned location have nothing to see.
      return {
        documentCompliance: { totalResidents: 0, residentsWithMissingDocs: 0, totalMissingDocs: 0, totalUnsignedDocs: 0, residentBreakdown: [] },
        incidentSummary: { openIncidents: 0, criticalIncidents: 0, unreviewedIncidents: 0, incidentsByType: {}, recentIncidents: [] },
        assessmentCompliance: { overdueAssessments: 0, pendingAssessments: 0, assessmentsDueThisWeek: 0, residentsMissingAssessments: 0 },
        taskCompliance: { overdueTasks: 0, urgentOpenTasks: 0 },
        surveyReadiness: { score: 100, checks: [] },
      };
    }

    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    const prevQ = previousQuarter(todayStr);
    const weekFromNow = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    // ── Active residents ──────────────────────────────────────────────────────
    const allMovedInResidents = await ctx.db
      .query("leads")
      .withIndex("by_stage", (q) => q.eq("stage", "moved_in"))
      .collect();
    const residents = effectiveLocationId
      ? allMovedInResidents.filter((r) => r.locationId === effectiveLocationId)
      : allMovedInResidents;
    const residentIds = new Set(residents.map((r) => r._id));

    // ── Documents ─────────────────────────────────────────────────────────────
    // Required doc types for compliance
    const REQUIRED_DOCS = [
      "admission_agreement",
      "hipaa_authorization",
      "financial_responsibility",
      "advance_directive",
      "physician_orders",
      "face_sheet",
    ];

    const residentBreakdown: Array<{
      leadId: string;
      residentName: string;
      missingDocs: number;
      unsignedDocs: number;
      stage: string;
    }> = [];

    let totalMissingDocs = 0;
    let totalUnsignedDocs = 0;
    let residentsWithMissingDocs = 0;

    for (const resident of residents) {
      const docs = await ctx.db
        .query("documents")
        .withIndex("by_lead", (q) => q.eq("leadId", resident._id))
        .collect();

      const docMap = new Map(docs.map((d) => [d.docType, d]));
      let missing = 0;
      let unsigned = 0;

      for (const required of REQUIRED_DOCS) {
        const doc = docMap.get(required);
        if (!doc || doc.status === "not_started") {
          missing++;
        } else if (doc.status === "sent") {
          unsigned++;
        }
      }

      if (missing > 0 || unsigned > 0) {
        residentsWithMissingDocs++;
        totalMissingDocs += missing;
        totalUnsignedDocs += unsigned;
        residentBreakdown.push({
          leadId: resident._id,
          residentName: `${resident.firstName} ${resident.lastName}`,
          missingDocs: missing,
          unsignedDocs: unsigned,
          stage: resident.stage,
        });
      }
    }

    // ── Incidents ─────────────────────────────────────────────────────────────
    const allOpenIncidents = await ctx.db
      .query("incidents")
      .withIndex("by_status", (q) => q.eq("status", "open"))
      .collect();
    const allUnderReviewIncidents = await ctx.db
      .query("incidents")
      .withIndex("by_status", (q) => q.eq("status", "under_review"))
      .collect();

    const openIncidents = effectiveLocationId
      ? allOpenIncidents.filter((i) => i.locationId === effectiveLocationId)
      : allOpenIncidents;
    const underReviewIncidents = effectiveLocationId
      ? allUnderReviewIncidents.filter((i) => i.locationId === effectiveLocationId)
      : allUnderReviewIncidents;

    const criticalIncidents = openIncidents.filter((i) => i.severity === "critical").length;
    const unreviewedIncidents = openIncidents.length;

    const incidentsByType: Record<string, number> = {};
    const allOpenAndReview = [...openIncidents, ...underReviewIncidents];
    for (const inc of allOpenAndReview) {
      incidentsByType[inc.incidentType] = (incidentsByType[inc.incidentType] ?? 0) + 1;
    }

    const recentIncidents = openIncidents.slice(0, 5).map((inc) => ({
      id: inc._id,
      residentName: inc.residentName ?? "Unknown",
      incidentType: inc.incidentType,
      severity: inc.severity,
      status: inc.status,
      incidentDate: inc.incidentDate,
    }));

    // ── Assessments ───────────────────────────────────────────────────────────
    const allPendingAssessments = await ctx.db
      .query("assessments")
      .withIndex("by_status", (q) => q.eq("status", "pending"))
      .collect();
    const pendingAssessments = effectiveLocationId
      ? allPendingAssessments.filter((a) => residentIds.has(a.leadId))
      : allPendingAssessments;

    const overdueAssessments = pendingAssessments.filter(
      (a) => a.scheduledDate && a.scheduledDate < todayStr,
    ).length;

    const assessmentsDueThisWeek = pendingAssessments.filter(
      (a) => a.scheduledDate && a.scheduledDate >= todayStr && a.scheduledDate <= weekFromNow,
    ).length;

    // Residents who have never had an assessment
    const residentIdsWithAssessments = new Set(
      pendingAssessments.map((a) => a.leadId as string),
    );
    const allInProgressAssessments = await ctx.db
      .query("assessments")
      .withIndex("by_status", (q) => q.eq("status", "in_progress"))
      .collect();
    const inProgressAssessments = effectiveLocationId
      ? allInProgressAssessments.filter((a) => residentIds.has(a.leadId))
      : allInProgressAssessments;
    for (const a of inProgressAssessments) residentIdsWithAssessments.add(a.leadId as string);
    const allCompletedAssessments = await ctx.db
      .query("assessments")
      .withIndex("by_status", (q) => q.eq("status", "completed"))
      .collect();
    const completedAssessments = effectiveLocationId
      ? allCompletedAssessments.filter((a) => residentIds.has(a.leadId))
      : allCompletedAssessments;
    for (const a of completedAssessments) residentIdsWithAssessments.add(a.leadId as string);

    const residentsMissingAssessments = residents.filter(
      (r) => !residentIdsWithAssessments.has(r._id as string),
    ).length;

    // ── Tasks ─────────────────────────────────────────────────────────────────
    // Tasks aren't lead-linked in this schema, so they can't be location-scoped —
    // treat them as facility-wide and visible to everyone (as before this milestone).
    const openTasks = await ctx.db
      .query("tasks")
      .withIndex("by_status", (q) => q.eq("status", "todo"))
      .collect();

    const overdueTasks = openTasks.filter((t) => t.dueDate && t.dueDate < todayStr).length;
    const urgentOpenTasks = openTasks.filter((t) => t.priority === "urgent").length;

    // ── Discharge notices (R432-270-11) ───────────────────────────────────────
    const activeNotices = (await ctx.db
      .query("discharge_notices")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .take(200))
      .filter((n) => !effectiveLocationId || n.locationId === effectiveLocationId);
    const lateOmbudsmanCopies = activeNotices.filter((n) => isOmbudsmanLate(n, todayStr)).length;

    // ── Dining and building logs (one community at a time) ───────────────────
    const logChecks: Array<{ label: string; passed: boolean; detail: string }> = [];
    if (effectiveLocationId) {
      const menuApproval = await ctx.db.query("menu_approvals").withIndex("by_approved_at").order("desc").first();
      const menuRows = await ctx.db.query("dining_menus").take(100);
      const lastMenuEdit = menuRows.reduce<string | null>((m, r) => (r.updatedAt && (!m || r.updatedAt > m) ? r.updatedAt : m), null);
      const menuOk = !approvalStale(menuApproval?.approvedAt ?? null, lastMenuEdit);
      const consults = await consultRows(ctx, residents.filter((r) => r.locationId === effectiveLocationId), todayStr);
      const consultsDue = consults.filter((c) => c.status === "overdue" || c.status === "never").length;
      const building = await buildingStatus(ctx, effectiveLocationId, new Date(now.getTime() - 30 * 86_400_000).toISOString());
      const drills = (await ctx.db.query("fire_drills").withIndex("by_year", (q) => q.eq("year", prevQ.year)).take(300))
        .filter((d) => d.locationId === effectiveLocationId);
      const missing = missingShifts(drills, prevQ.year, prevQ.quarter);
      logChecks.push(
        {
          label: "Cycle menu approved by dietitian",
          passed: menuOk,
          detail: menuOk ? `Signed by ${menuApproval?.dietitianName}` : menuApproval ? "Menu changed since the dietitian signed" : "No dietitian approval on file",
        },
        {
          label: "Therapeutic diet consults current",
          passed: consultsDue === 0,
          detail: consultsDue === 0 ? `${consults.length} resident(s) on therapeutic diets, all seen this quarter` : `${consultsDue} resident(s) need a dietitian consult`,
        },
        {
          label: "Hot water checked and in range",
          passed: !isLate(building.lastWater, todayStr, WATER_POLICY_DAYS) && building.outOfRange === 0,
          detail: isLate(building.lastWater, todayStr, WATER_POLICY_DAYS)
            ? `No check in the last ${WATER_POLICY_DAYS} days`
            : building.outOfRange > 0 ? `${building.outOfRange} reading(s) outside ${WATER_MIN_F}–${WATER_MAX_F} °F in 30 days` : "Checked this week, all in range",
        },
        {
          label: "Administrator safety inspection",
          passed: !isLate(building.lastInspection, todayStr, INSPECTION_POLICY_DAYS),
          detail: building.lastInspection ? `Last done ${building.lastInspection}` : "No inspection on file",
        },
        {
          label: `Fire drills every shift, Q${prevQ.quarter} ${prevQ.year}`,
          passed: missing.length === 0,
          detail: missing.length === 0 ? "Day, evening and night shifts drilled" : `No drill on the ${missing.join(", ")} shift`,
        },
      );
    }

    // ── Survey Readiness Score ─────────────────────────────────────────────────
    const checks: Array<{ label: string; passed: boolean; detail: string }> = [
      {
        label: "No critical open incidents",
        passed: criticalIncidents === 0,
        detail: criticalIncidents === 0 ? "All clear" : `${criticalIncidents} critical incident(s) open`,
      },
      {
        label: "All resident documents complete",
        passed: totalMissingDocs === 0,
        detail:
          totalMissingDocs === 0
            ? "All required documents on file"
            : `${totalMissingDocs} required document(s) missing`,
      },
      {
        label: "No unsigned documents",
        passed: totalUnsignedDocs === 0,
        detail:
          totalUnsignedDocs === 0 ? "All documents signed" : `${totalUnsignedDocs} document(s) awaiting signature`,
      },
      {
        label: "No overdue assessments",
        passed: overdueAssessments === 0,
        detail:
          overdueAssessments === 0 ? "Assessments up to date" : `${overdueAssessments} overdue assessment(s)`,
      },
      {
        label: "All residents have assessments",
        passed: residentsMissingAssessments === 0,
        detail:
          residentsMissingAssessments === 0
            ? "All residents assessed"
            : `${residentsMissingAssessments} resident(s) never assessed`,
      },
      {
        label: "No overdue urgent tasks",
        passed: overdueTasks === 0,
        detail: overdueTasks === 0 ? "Tasks on schedule" : `${overdueTasks} task(s) overdue`,
      },
      {
        label: "Discharge notices sent to ombudsman",
        passed: lateOmbudsmanCopies === 0,
        detail:
          lateOmbudsmanCopies === 0
            ? `${activeNotices.length} active notice(s), all copies sent`
            : `${lateOmbudsmanCopies} notice(s) missing the same-day ombudsman copy`,
      },
      {
        label: "Incident response timely",
        passed: underReviewIncidents.length <= 3,
        detail:
          underReviewIncidents.length <= 3
            ? "Incident response on track"
            : `${underReviewIncidents.length} incidents under review`,
      },
      ...logChecks,
    ];

    const passedCount = checks.filter((c) => c.passed).length;
    const score = Math.round((passedCount / checks.length) * 100);

    return {
      documentCompliance: {
        totalResidents: residents.length,
        residentsWithMissingDocs,
        totalMissingDocs,
        totalUnsignedDocs,
        residentBreakdown,
      },
      incidentSummary: {
        openIncidents: openIncidents.length,
        criticalIncidents,
        unreviewedIncidents,
        incidentsByType,
        recentIncidents,
      },
      assessmentCompliance: {
        overdueAssessments,
        pendingAssessments: pendingAssessments.length,
        assessmentsDueThisWeek,
        residentsMissingAssessments,
      },
      taskCompliance: {
        overdueTasks,
        urgentOpenTasks,
      },
      surveyReadiness: {
        score,
        checks,
      },
    };
  },
});

// Detailed document compliance per resident
export const getDocumentComplianceDetail = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });

    const lead = await ctx.db.get(args.leadId);
    if (!lead) throw new ConvexError({ message: "Resident not found", code: "NOT_FOUND" });

    const docs = await ctx.db
      .query("documents")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .collect();

    return { lead, docs };
  },
});
