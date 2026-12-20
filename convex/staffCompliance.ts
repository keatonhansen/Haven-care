import { stableToken } from "./authIdentity";
/**
 * Staff Compliance backend — Utah Assisted Living R432-270
 *
 * Covers:
 *  - Staff certifications (CNA, CPR/First Aid, Food Handler, Background Check, TB)
 *  - Annual in-service training (12 required Utah topics)
 *  - New-hire orientation (30-day deadline) + 16-hr core competency (non-CNAs)
 *  - Fire drills (quarterly per shift) + Disaster drills (semi-annual)
 *  - Survey readiness checks for staff compliance
 */

import { query, mutation } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel.d.ts";
import { logAction } from "./auditLog.ts";
import { diffFields } from "./surveyLogic.ts";

// ── Utah R432-270 Annual Training Topics ─────────────────────────────────────
export const UTAH_TRAINING_TOPICS = [
  { key: "abuse_neglect", label: "Abuse & Neglect Reporting", rule: "R432-270-9" },
  { key: "accident_prevention", label: "Accident Prevention & Safety", rule: "R432-270-9" },
  { key: "communication", label: "Communication Skills", rule: "R432-270-9" },
  { key: "dementia", label: "Dementia & Alzheimer's Care", rule: "R432-270-9" },
  { key: "first_aid", label: "First Aid & Emergency Procedures", rule: "R432-270-9" },
  { key: "housekeeping", label: "Housekeeping & Sanitation", rule: "R432-270-9" },
  { key: "medication_assistance", label: "Medication Assistance", rule: "R432-270-9" },
  { key: "nutrition", label: "Nutrition & Food Handling", rule: "R432-270-9" },
  { key: "personal_care", label: "Personal Care & ADLs", rule: "R432-270-9" },
  { key: "recognizing_illness", label: "Recognizing Illness & Health Changes", rule: "R432-270-9" },
  { key: "resident_rights", label: "Resident Rights", rule: "R432-270-9" },
  { key: "core_competency_review", label: "Core Competency Review", rule: "R432-270-9" },
] as const;

export type TrainingTopicKey = typeof UTAH_TRAINING_TOPICS[number]["key"];

// ── Cert type labels ──────────────────────────────────────────────────────────
export const CERT_LABELS: Record<string, string> = {
  cna_license: "CNA License",
  cpr_first_aid: "CPR / First Aid",
  food_handler: "Food Handler Permit",
  background_check: "Background Check",
  tb_test: "TB Test",
  other: "Other",
};

export const CERT_RULES: Record<string, string> = {
  cna_license: "R432-270-9 · 2-year renewal, 200 hrs worked",
  cpr_first_aid: "R432-270-26(1) · 1 certified staff on duty at all times",
  food_handler: "Utah Code 26B-7 · 3-year renewal",
  background_check: "R432-270-7 · Required before hire",
  tb_test: "R432-270-8(15) · Within 2 weeks of hire",
  other: "",
};

// ── Helpers ───────────────────────────────────────────────────────────────────

async function requireUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  const user = await ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
    .unique();
  if (!user) throw new ConvexError({ message: "User not found", code: "NOT_FOUND" });
  return user;
}

export function computeCertStatus(expiryDate?: string): "current" | "expiring_soon" | "expired" | "pending" {
  if (!expiryDate) return "pending";
  const today = new Date().toISOString().slice(0, 10);
  const sixtyDaysOut = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  if (expiryDate < today) return "expired";
  if (expiryDate <= sixtyDaysOut) return "expiring_soon";
  return "current";
}

// ── Certifications ────────────────────────────────────────────────────────────

export const listCertifications = query({
  args: { userId: v.optional(v.id("users")) },
  handler: async (ctx, args) => {
    await requireUser(ctx);
    if (args.userId) {
      return ctx.db
        .query("staff_certifications")
        .withIndex("by_user", (q) => q.eq("userId", args.userId!))
        .collect();
    }
    return ctx.db.query("staff_certifications").collect();
  },
});

export const upsertCertification = mutation({
  args: {
    userId: v.id("users"),
    type: v.union(
      v.literal("cna_license"),
      v.literal("cpr_first_aid"),
      v.literal("food_handler"),
      v.literal("background_check"),
      v.literal("tb_test"),
      v.literal("other"),
    ),
    certNumber: v.optional(v.string()),
    issuedDate: v.optional(v.string()),
    expiryDate: v.optional(v.string()),
    issuingBody: v.optional(v.string()),
    notes: v.optional(v.string()),
    // A new scan replaces the one on file; leave out to keep the current one
    storageId: v.optional(v.id("_storage")),
    fileName: v.optional(v.string()),
    existingId: v.optional(v.id("staff_certifications")),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const status = computeCertStatus(args.expiryDate);
    const { existingId, storageId, fileName, ...fields } = args;
    if (storageId && !fileName?.trim()) throw new ConvexError({ message: "The scanned file needs a name", code: "BAD_REQUEST" });
    const file = storageId ? { storageId, fileName: fileName!.trim().slice(0, 200) } : {};
    const staff = await ctx.db.get(args.userId);
    if (!staff) throw new ConvexError({ message: "Staff member not found", code: "NOT_FOUND" });
    const label = `${staff.name ?? "Staff"} · ${CERT_LABELS[args.type] ?? args.type}`;

    if (existingId) {
      const before = await ctx.db.get(existingId);
      if (!before) throw new ConvexError({ message: "Certification not found", code: "NOT_FOUND" });
      await ctx.db.patch(existingId, { ...fields, ...file, status, updatedBy: user._id });
      if (storageId && before.storageId && before.storageId !== storageId) await ctx.storage.delete(before.storageId);
      if (storageId) {
        await logAction(ctx, {
          action: "certification.scan", resourceType: "user", resourceId: existingId, resourceLabel: label,
          description: `${before.storageId ? "Replaced" : "Attached"} scanned copy of ${label}`,
        });
      }
      const diff = diffFields(before, fields);
      if (diff) {
        await logAction(ctx, {
          action: "certification.update", resourceType: "user", resourceId: existingId, resourceLabel: label,
          description: `Updated ${label}: ${Object.keys(diff.after).join(", ")}`, before: diff.before, after: diff.after,
        });
      }
      return existingId;
    }
    const id = await ctx.db.insert("staff_certifications", { ...fields, ...file, status, updatedBy: user._id });
    await logAction(ctx, {
      action: "certification.create", resourceType: "user", resourceId: id, resourceLabel: label,
      description: `Added ${label}${args.expiryDate ? `, expires ${args.expiryDate}` : ""}${storageId ? " with scanned copy" : ""}`,
      after: { certNumber: args.certNumber ?? null, expiryDate: args.expiryDate ?? null },
    });
    return id;
  },
});

export const deleteCertification = mutation({
  args: { id: v.id("staff_certifications") },
  handler: async (ctx, args) => {
    await requireUser(ctx);
    const existing = await ctx.db.get(args.id);
    if (!existing) return;
    const staff = await ctx.db.get(existing.userId);
    await ctx.db.delete(args.id);
    if (existing.storageId) await ctx.storage.delete(existing.storageId);
    await logAction(ctx, {
      action: "certification.delete", resourceType: "user", resourceId: args.id,
      resourceLabel: `${staff?.name ?? "Staff"} · ${CERT_LABELS[existing.type] ?? existing.type}`,
      description: `Removed ${CERT_LABELS[existing.type] ?? existing.type} for ${staff?.name ?? "staff"}`,
      before: { certNumber: existing.certNumber ?? null, expiryDate: existing.expiryDate ?? null },
    });
  },
});

// ── Training ──────────────────────────────────────────────────────────────────

export const listTraining = query({
  args: { userId: v.id("users"), year: v.number() },
  handler: async (ctx, args) => {
    await requireUser(ctx);
    return ctx.db
      .query("staff_training")
      .withIndex("by_user_and_year", (q) =>
        q.eq("userId", args.userId).eq("year", args.year),
      )
      .collect();
  },
});

export const upsertTraining = mutation({
  args: {
    userId: v.id("users"),
    year: v.number(),
    topic: v.string(),
    completedDate: v.optional(v.string()),
    hoursCompleted: v.optional(v.number()),
    trainerName: v.optional(v.string()),
    notes: v.optional(v.string()),
    isComplete: v.boolean(),
    existingId: v.optional(v.id("staff_training")),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const { existingId, ...fields } = args;
    if (existingId) {
      await ctx.db.patch(existingId, { ...fields, updatedBy: user._id });
      return existingId;
    }
    return ctx.db.insert("staff_training", { ...fields, updatedBy: user._id });
  },
});

// ── Orientation ───────────────────────────────────────────────────────────────

export const getOrientation = query({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    await requireUser(ctx);
    return ctx.db
      .query("staff_orientation")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .unique();
  },
});

export const upsertOrientation = mutation({
  args: {
    userId: v.id("users"),
    hireDate: v.string(),
    orientationCompletedDate: v.optional(v.string()),
    coreTrainingRequired: v.boolean(),
    coreTrainingHoursCompleted: v.optional(v.number()),
    coreTrainingCompletedDate: v.optional(v.string()),
    notes: v.optional(v.string()),
    existingId: v.optional(v.id("staff_orientation")),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const { existingId, ...fields } = args;
    // 30-day orientation deadline from hire
    const due = new Date(fields.hireDate);
    due.setDate(due.getDate() + 30);
    const orientationDueDate = due.toISOString().slice(0, 10);

    if (existingId) {
      await ctx.db.patch(existingId, { ...fields, orientationDueDate, updatedBy: user._id });
      return existingId;
    }
    return ctx.db.insert("staff_orientation", { ...fields, orientationDueDate, updatedBy: user._id });
  },
});

// ── Fire / Disaster Drills ────────────────────────────────────────────────────
// Logging and listing drills per community lives in building.ts.

// ── Staff Compliance Overview (aggregated) ────────────────────────────────────

export const getStaffComplianceOverview = query({
  args: {},
  handler: async (ctx): Promise<{
    staffCount: number;
    certsByType: Record<string, { current: number; expiring: number; expired: number; missing: number; total: number }>;
    expiringSoonCerts: Array<{ staffName: string; certType: string; expiryDate: string; daysLeft: number; userId: string }>;
    expiredCerts: Array<{ staffName: string; certType: string; expiryDate: string; daysOverdue: number; userId: string }>;
    cprCoverageOk: boolean;  // at least 1 staff with current CPR
    orientationOverdue: Array<{ staffName: string; dueDate: string; userId: string }>;
    trainingYear: number;
    trainingByStaff: Array<{ userId: string; staffName: string; topicsComplete: number; topicsTotal: number }>;
    drillYear: number;
    firedrillCompliance: { required: number; completed: number; byQuarterShift: Record<string, boolean> };
    disasterDrillCompliance: { required: number; completed: number };
    surveyChecks: Array<{ label: string; passed: boolean; detail: string; rule?: string }>;
  }> => {
    await requireUser(ctx);

    const today = new Date().toISOString().slice(0, 10);
    const currentYear = new Date().getFullYear();
    const currentMonth = new Date().getMonth() + 1;

    // All active staff
    const allUsers = await ctx.db.query("users").collect();
    const staff = allUsers.filter((u) => u.isActive !== false && u.name);
    const staffCount = staff.length;
    const staffIds = new Set(staff.map((u) => u._id));

    // All certs
    const allCerts = await ctx.db.query("staff_certifications").collect();
    // Recompute status live
    const certsWithStatus = allCerts.map((c) => ({
      ...c,
      status: computeCertStatus(c.expiryDate),
    }));

    // Cert summary by type
    const certTypes = ["cna_license", "cpr_first_aid", "food_handler", "background_check", "tb_test"];
    const certsByType: Record<string, { current: number; expiring: number; expired: number; missing: number; total: number }> = {};

    for (const type of certTypes) {
      const typeCerts = certsWithStatus.filter((c) => c.type === type && staffIds.has(c.userId));
      const staffWithCert = new Set(typeCerts.map((c) => c.userId));
      const missing = staff.filter((u) => !staffWithCert.has(u._id)).length;
      certsByType[type] = {
        current: typeCerts.filter((c) => c.status === "current").length,
        expiring: typeCerts.filter((c) => c.status === "expiring_soon").length,
        expired: typeCerts.filter((c) => c.status === "expired").length,
        missing,
        total: staffCount,
      };
    }

    // Expiring / expired alerts
    const sixtyDays = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const expiringSoonCerts: Array<{ staffName: string; certType: string; expiryDate: string; daysLeft: number; userId: string }> = [];
    const expiredCerts: Array<{ staffName: string; certType: string; expiryDate: string; daysOverdue: number; userId: string }> = [];

    for (const cert of certsWithStatus) {
      if (!staffIds.has(cert.userId)) continue;
      const staffMember = staff.find((u) => u._id === cert.userId);
      const staffName = staffMember?.name ?? "Unknown";
      if (!cert.expiryDate) continue;

      if (cert.status === "expired") {
        const days = Math.floor((new Date(today).getTime() - new Date(cert.expiryDate).getTime()) / 86400000);
        expiredCerts.push({ staffName, certType: cert.type, expiryDate: cert.expiryDate, daysOverdue: days, userId: cert.userId });
      } else if (cert.status === "expiring_soon") {
        const days = Math.floor((new Date(cert.expiryDate).getTime() - new Date(today).getTime()) / 86400000);
        expiringSoonCerts.push({ staffName, certType: cert.type, expiryDate: cert.expiryDate, daysLeft: days, userId: cert.userId });
      }
    }

    // CPR coverage: at least one staff with current CPR
    const cprCerts = certsWithStatus.filter((c) => c.type === "cpr_first_aid" && staffIds.has(c.userId));
    const cprCoverageOk = cprCerts.some((c) => c.status === "current");

    // Orientation overdue
    const allOrientations = await ctx.db.query("staff_orientation").collect();
    const orientationOverdue: Array<{ staffName: string; dueDate: string; userId: string }> = [];
    for (const o of allOrientations) {
      if (!staffIds.has(o.userId)) continue;
      if (!o.orientationCompletedDate && o.orientationDueDate < today) {
        const staffMember = staff.find((u) => u._id === o.userId);
        orientationOverdue.push({
          staffName: staffMember?.name ?? "Unknown",
          dueDate: o.orientationDueDate,
          userId: o.userId,
        });
      }
    }

    // Training this year
    const allTraining = await ctx.db
      .query("staff_training")
      .withIndex("by_year", (q) => q.eq("year", currentYear))
      .collect();

    const topicsTotal = 12; // UTAH_TRAINING_TOPICS.length
    const trainingByStaff = staff.map((u) => {
      const staffTraining = allTraining.filter((t) => t.userId === u._id && t.isComplete);
      const uniqueTopics = new Set(staffTraining.map((t) => t.topic));
      return {
        userId: u._id as string,
        staffName: u.name ?? "Unknown",
        topicsComplete: uniqueTopics.size,
        topicsTotal,
      };
    });

    // Drill compliance
    const drills = await ctx.db
      .query("fire_drills")
      .withIndex("by_year", (q) => q.eq("year", currentYear))
      .collect();

    const fireDrills = drills.filter((d) => d.drillType === "fire");
    const disasterDrills = drills.filter((d) => d.drillType === "disaster");

    // Utah: quarterly fire drills per shift (day/evening/night) = 12 required/year
    // Track which Q/shift combos have been done
    const shifts = ["day", "evening", "night"] as const;
    const currentQ = Math.ceil(currentMonth / 3);
    const byQuarterShift: Record<string, boolean> = {};
    for (let q = 1; q <= 4; q++) {
      for (const shift of shifts) {
        const key = `Q${q}-${shift}`;
        byQuarterShift[key] = fireDrills.some(
          (d) => (d.quarter === q || Math.ceil(new Date(d.drillDate).getMonth() / 3 + 1) === q) && d.shift === shift,
        );
      }
    }
    const fireRequired = currentQ * 3; // 3 shifts × quarters elapsed so far
    const fireCompleted = Object.values(byQuarterShift).filter((v) => v).length;

    // Utah: semi-annual disaster drills = 2 required/year
    const disasterRequired = 2;
    const disasterCompleted = Math.min(disasterDrills.length, 2);

    // Survey checks specific to staff compliance
    const staffSurveyChecks: Array<{ label: string; passed: boolean; detail: string; rule?: string }> = [
      {
        label: "CPR/First Aid coverage",
        passed: cprCoverageOk,
        detail: cprCoverageOk ? "At least 1 staff with current CPR on file" : "No staff with current CPR certification found",
        rule: "R432-270-26(1)",
      },
      {
        label: "No expired certifications",
        passed: expiredCerts.length === 0,
        detail: expiredCerts.length === 0 ? "All certifications current" : `${expiredCerts.length} expired cert(s) on file`,
        rule: "R432-270-9",
      },
      {
        label: "No overdue orientations",
        passed: orientationOverdue.length === 0,
        detail: orientationOverdue.length === 0 ? "All new hires oriented on time" : `${orientationOverdue.length} staff orientation(s) overdue`,
        rule: "R432-270-9",
      },
      {
        label: "Fire drills on schedule",
        passed: fireCompleted >= fireRequired,
        detail: fireCompleted >= fireRequired
          ? `${fireCompleted} fire drills logged this year`
          : `${fireCompleted}/${fireRequired} required fire drills completed`,
        rule: "R432-270-25",
      },
      {
        label: "Disaster drills on schedule",
        passed: disasterCompleted >= disasterRequired,
        detail: disasterCompleted >= disasterRequired
          ? "Both semi-annual disaster drills completed"
          : `${disasterCompleted}/${disasterRequired} disaster drills completed`,
        rule: "R432-270-25",
      },
      {
        label: "Annual training on track",
        passed: trainingByStaff.every((s) => s.topicsComplete >= topicsTotal),
        detail: (() => {
          const incomplete = trainingByStaff.filter((s) => s.topicsComplete < topicsTotal).length;
          return incomplete === 0 ? "All staff completed annual training" : `${incomplete} staff member(s) with incomplete annual training`;
        })(),
        rule: "R432-270-9",
      },
    ];

    return {
      staffCount,
      certsByType,
      expiringSoonCerts,
      expiredCerts,
      cprCoverageOk,
      orientationOverdue,
      trainingYear: currentYear,
      trainingByStaff,
      drillYear: currentYear,
      firedrillCompliance: { required: fireRequired, completed: fireCompleted, byQuarterShift },
      disasterDrillCompliance: { required: disasterRequired, completed: disasterCompleted },
      surveyChecks: staffSurveyChecks,
    };
  },
});

// Individual staff detail: certs + training + orientation
export const getStaffDetail = query({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    await requireUser(ctx);
    const currentYear = new Date().getFullYear();
    const [user, certs, training, orientation] = await Promise.all([
      ctx.db.get(args.userId),
      ctx.db.query("staff_certifications").withIndex("by_user", (q) => q.eq("userId", args.userId)).collect(),
      ctx.db.query("staff_training").withIndex("by_user_and_year", (q) => q.eq("userId", args.userId).eq("year", currentYear)).collect(),
      ctx.db.query("staff_orientation").withIndex("by_user", (q) => q.eq("userId", args.userId)).unique(),
    ]);
    return {
      user,
      certs: certs.map((c) => ({ ...c, status: computeCertStatus(c.expiryDate) })),
      training,
      orientation,
      currentYear,
    };
  },
});
