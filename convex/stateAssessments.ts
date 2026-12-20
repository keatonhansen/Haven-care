import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, canAccessLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { addDaysToDate, isValidDate } from "./clinicalReviewLogic.ts";
import {
  ASSESSMENT_TYPES, LEVEL_KEYS, NARRATIVE_KEYS, REASSESS_DAYS, TASK_KEYS, TYPE_I_MAX_DEPENDENT_ADLS, exceedsTypeIDependency,
  areasComplete, assessmentDue, missingForSigning, type AssessmentDraft, type AssessmentDue,
} from "./stateAssessmentLogic.ts";

import type { Level } from "./permissionsLogic.ts";
import { can } from "./permissionGuard.ts";

/** Only nursing and clinical leadership sign as the licensed professional (R432-270-12(2)). Licence-based, so not configurable. */
const SIGN_ROLES = new Set(["nursing", "clinical", "corporate"]);
/** A permission level on state_assessments, or a fixed set of roles (signing). */
type Gate = Level | ReadonlySet<string>;
const MAX_HISTORY = 40;
const MAX_TEXT = 4000;

const typeValidator = v.union(v.literal("initial"), v.literal("six_month"), v.literal("significant_change"));
const levelValidator = v.union(v.literal("independent"), v.literal("assistance"), v.literal("dependent"));
const responsibleValidator = v.union(
  v.literal("not_applicable"), v.literal("resident"), v.literal("family"),
  v.literal("facility_nurse"), v.literal("home_health"), v.literal("hospice"),
);

const draftFields = {
  assessmentType: typeValidator,
  assessmentDate: v.string(),
  levels: v.record(v.string(), levelValidator),
  narratives: v.record(v.string(), v.string()),
  continence: v.optional(v.union(v.literal("bowel_bladder"), v.literal("bowel_only"), v.literal("bladder_only"), v.literal("neither"))),
  medicationLevel: v.optional(v.union(v.literal("self_administer"), v.literal("self_direct"), v.literal("family"), v.literal("staff"), v.literal("agency"))),
  familyWaiverOnFile: v.optional(v.boolean()),
  nursingTasks: v.record(v.string(), responsibleValidator),
  sideRail: v.optional(v.union(v.literal("none"), v.literal("half_rail"), v.literal("bed_cane"))),
  sideRailCognitiveOk: v.optional(v.boolean()),
  sideRailEntrapmentChecked: v.optional(v.boolean()),
  weightLbs: v.optional(v.number()),
  criteria: v.optional(v.union(v.literal("type_i"), v.literal("type_ii"))),
};

function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

async function passes(ctx: QueryCtx, user: Doc<"users">, gate: Gate): Promise<boolean> {
  if (typeof gate === "string") return can(ctx, user, "state_assessments", gate);
  return !!user.role && gate.has(user.role);
}

async function requireResident(ctx: QueryCtx, leadId: Id<"leads">, gate: Gate) {
  const user = await getCurrentUser(ctx);
  if (!user) fail("UNAUTHENTICATED", "Not signed in");
  if (!(await passes(ctx, user, gate))) fail("FORBIDDEN", "You don't have permission to do this");
  const lead = await ctx.db.get(leadId);
  if (!lead) fail("NOT_FOUND", "Resident not found");
  if (!canAccessLocation(user, lead.locationId)) fail("FORBIDDEN", "This resident is at another community");
  return { user, lead };
}

async function requireDraft(ctx: MutationCtx, id: Id<"state_assessments">, gate: Gate) {
  const row = await ctx.db.get(id);
  if (!row) fail("NOT_FOUND", "Assessment not found");
  const { user, lead } = await requireResident(ctx, row.leadId, gate);
  if (row.status === "signed") fail("CONFLICT", "Signed assessments can't be changed. Start a new one instead.");
  return { user, lead, row };
}

const residentName = (lead: Doc<"leads">) => `${lead.firstName} ${lead.lastName}`.trim();

/** Drop unknown keys and trim long text so a bad client can't bloat the record. */
function cleanDraft(d: AssessmentDraft): AssessmentDraft {
  if (!isValidDate(d.assessmentDate)) fail("BAD_REQUEST", "Assessment date must be YYYY-MM-DD");
  if (d.weightLbs !== undefined && (!Number.isFinite(d.weightLbs) || d.weightLbs <= 0 || d.weightLbs > 1000)) {
    fail("BAD_REQUEST", "Weight must be between 1 and 1000 lb");
  }
  const pick = <T>(rec: Record<string, T>, keys: Set<string>) =>
    Object.fromEntries(Object.entries(rec).filter(([k]) => keys.has(k))) as Record<string, T>;
  const narratives = Object.fromEntries(
    Object.entries(pick(d.narratives, NARRATIVE_KEYS)).map(([k, t]) => [k, t.slice(0, MAX_TEXT)]).filter(([, t]) => t.trim()),
  );
  return { ...d, levels: pick(d.levels, LEVEL_KEYS), narratives, nursingTasks: pick(d.nursingTasks, TASK_KEYS) };
}

function toDraft(row: Doc<"state_assessments">): AssessmentDraft {
  return {
    assessmentType: row.assessmentType,
    assessmentDate: row.assessmentDate,
    levels: row.levels,
    narratives: row.narratives,
    continence: row.continence,
    medicationLevel: row.medicationLevel,
    familyWaiverOnFile: row.familyWaiverOnFile,
    nursingTasks: row.nursingTasks,
    sideRail: row.sideRail,
    sideRailCognitiveOk: row.sideRailCognitiveOk,
    sideRailEntrapmentChecked: row.sideRailEntrapmentChecked,
    weightLbs: row.weightLbs,
    criteria: row.criteria,
  };
}

// ─── Queries ─────────────────────────────────────────────────────────────────

export type StateAssessmentSummary = {
  _id: Id<"state_assessments">;
  assessmentType: Doc<"state_assessments">["assessmentType"];
  assessmentDate: string;
  status: "draft" | "signed";
  areasDone: number;
  criteria: Doc<"state_assessments">["criteria"] | null;
  signerName: string | null;
  signerCredential: string | null;
  signedAt: string | null;
};

export const forResident = query({
  args: { leadId: v.id("leads"), today: v.string() },
  handler: async (ctx, args): Promise<{
    history: StateAssessmentSummary[];
    due: AssessmentDue;
    canEdit: boolean;
    canSign: boolean;
  } | null> => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "state_assessments", "view"))) return null;
    const lead = await ctx.db.get(args.leadId);
    if (!lead || !canAccessLocation(user, lead.locationId)) return null;
    if (!isValidDate(args.today)) fail("BAD_REQUEST", "Date must be YYYY-MM-DD");
    const rows = await ctx.db
      .query("state_assessments")
      .withIndex("by_lead_and_date", (q) => q.eq("leadId", args.leadId))
      .order("desc")
      .take(MAX_HISTORY);
    const latestSigned = rows.find((r) => r.status === "signed");
    return {
      history: rows.map((r) => ({
        _id: r._id,
        assessmentType: r.assessmentType,
        assessmentDate: r.assessmentDate,
        status: r.status,
        areasDone: areasComplete(toDraft(r)),
        criteria: r.criteria ?? null,
        signerName: r.signerName ?? null,
        signerCredential: r.signerCredential ?? null,
        signedAt: r.signedAt ?? null,
      })),
      due: assessmentDue({ moveInDate: lead.moveInDate ?? null, latestSignedDate: latestSigned?.assessmentDate ?? null, today: args.today }),
      canEdit: await can(ctx, user, "state_assessments", "edit"),
      canSign: !!user.role && SIGN_ROLES.has(user.role),
    };
  },
});

export const get = query({
  args: { id: v.id("state_assessments") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.id);
    if (!row) return null;
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "state_assessments", "view"))) return null;
    const lead = await ctx.db.get(row.leadId);
    if (!lead || !canAccessLocation(user, lead.locationId)) return null;
    return {
      ...row,
      residentName: residentName(lead),
      dateOfBirth: lead.dateOfBirth ?? null,
      moveInDate: lead.moveInDate ?? null,
      missing: missingForSigning(toDraft(row)),
    };
  },
});

// ─── Mutations ───────────────────────────────────────────────────────────────

/** Start a new assessment. Reassessments start from the last signed one so nurses only update what changed. */
export const create = mutation({
  args: { leadId: v.id("leads"), assessmentType: typeValidator, assessmentDate: v.string() },
  handler: async (ctx, args): Promise<Id<"state_assessments">> => {
    const { user, lead } = await requireResident(ctx, args.leadId, "edit");
    if (!isValidDate(args.assessmentDate)) fail("BAD_REQUEST", "Assessment date must be YYYY-MM-DD");
    const recent = await ctx.db
      .query("state_assessments")
      .withIndex("by_lead_and_date", (q) => q.eq("leadId", args.leadId))
      .order("desc")
      .take(MAX_HISTORY);
    if (recent.some((r) => r.status === "draft")) fail("CONFLICT", "Finish or delete the open draft first");
    const base = args.assessmentType === "initial" ? null : recent.find((r) => r.status === "signed");
    const content = base
      ? { ...toDraft(base), criteria: undefined }
      : { levels: {}, narratives: {}, nursingTasks: {} };
    const id = await ctx.db.insert("state_assessments", {
      ...content,
      leadId: args.leadId,
      locationId: lead.locationId,
      assessmentType: args.assessmentType,
      assessmentDate: args.assessmentDate,
      status: "draft",
      createdBy: user._id,
    });
    await logAction(ctx, {
      action: "state_assessment.created",
      resourceType: "state_assessment",
      resourceId: id,
      resourceLabel: `${ASSESSMENT_TYPES[args.assessmentType]} · ${residentName(lead)}`,
      description: `Started ${ASSESSMENT_TYPES[args.assessmentType].toLowerCase()} state assessment for ${residentName(lead)}`,
      leadId: args.leadId,
    });
    return id;
  },
});

export const saveDraft = mutation({
  args: { id: v.id("state_assessments"), ...draftFields },
  handler: async (ctx, args) => {
    const { id, ...fields } = args;
    const { user } = await requireDraft(ctx, id, "edit");
    // Explicit undefineds clear optional fields on patch
    const clean = cleanDraft(fields);
    await ctx.db.patch(id, {
      ...clean,
      continence: clean.continence,
      medicationLevel: clean.medicationLevel,
      familyWaiverOnFile: clean.familyWaiverOnFile,
      sideRail: clean.sideRail,
      sideRailCognitiveOk: clean.sideRailCognitiveOk,
      sideRailEntrapmentChecked: clean.sideRailEntrapmentChecked,
      weightLbs: clean.weightLbs,
      criteria: clean.criteria,
      updatedBy: user._id,
    });
    return { missing: missingForSigning(clean) };
  },
});

/** Licensed professional signs the saved draft. Every state area and the criteria statement are required. */
export const sign = mutation({
  args: {
    id: v.id("state_assessments"),
    signerName: v.string(),
    signerCredential: v.union(v.literal("RN"), v.literal("APRN"), v.literal("PA"), v.literal("MD")),
    attest: v.boolean(),
    // Signer attests the resident meets DLBC admission and level-of-care criteria
    dlbcAttest: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { user, lead, row } = await requireDraft(ctx, args.id, SIGN_ROLES);
    const name = args.signerName.trim();
    if (!name) fail("BAD_REQUEST", "Type your full name to sign");
    if (!args.attest) fail("BAD_REQUEST", "Confirm the criteria statement to sign");
    const missing = missingForSigning(toDraft(row));
    if (missing.length > 0) fail("BAD_REQUEST", `Complete before signing: ${missing.join(", ")}`);
    if (!args.dlbcAttest) fail("BAD_REQUEST", "Attest that the resident meets DLBC admission and level-of-care criteria");
    if (exceedsTypeIDependency(row)) {
      fail("BAD_REQUEST", `More than ${TYPE_I_MAX_DEPENDENT_ADLS} dependent ADLs doesn't meet Type I criteria. Choose Type II or update the ADL scores.`);
    }
    const signedAt = new Date().toISOString();
    // Keep the existing reassessment reminder (alerts, handoff, clinical board) in step with the signed form
    const review = await ctx.db
      .query("resident_reviews")
      .withIndex("by_lead_and_kind", (q) => q.eq("leadId", row.leadId).eq("kind", "reassessment"))
      .first();
    const intervalDays = Math.min(review?.intervalDays ?? REASSESS_DAYS, REASSESS_DAYS);
    const nextDue = addDaysToDate(row.assessmentDate, intervalDays);
    await ctx.db.patch(row._id, {
      status: "signed", signerName: name, signerCredential: args.signerCredential, signedAt, signedBy: user._id, updatedBy: user._id,
      dlbcAttest: true, nextDueDate: nextDue,
    });
    const reviewFields = { dueDate: nextDue, intervalDays, lastCompletedDate: row.assessmentDate, lastCompletedBy: user._id, updatedBy: user._id };
    if (review) await ctx.db.patch(review._id, reviewFields);
    else await ctx.db.insert("resident_reviews", { leadId: row.leadId, locationId: lead.locationId, kind: "reassessment", ...reviewFields });

    await logAction(ctx, {
      action: "state_assessment.signed",
      resourceType: "state_assessment",
      resourceId: row._id,
      resourceLabel: `${ASSESSMENT_TYPES[row.assessmentType]} · ${residentName(lead)}`,
      after: { signerName: name, signerCredential: args.signerCredential, criteria: row.criteria, dlbcAttest: true, nextDue },
      description: `${name}, ${args.signerCredential} signed the state assessment for ${residentName(lead)}; next due ${nextDue}`,
      leadId: row.leadId,
    });
    return { nextDue };
  },
});

export const removeDraft = mutation({
  args: { id: v.id("state_assessments") },
  handler: async (ctx, args) => {
    const { lead, row } = await requireDraft(ctx, args.id, "edit");
    await ctx.db.delete(row._id);
    await logAction(ctx, {
      action: "state_assessment.deleted",
      resourceType: "state_assessment",
      resourceId: row._id,
      resourceLabel: `${ASSESSMENT_TYPES[row.assessmentType]} · ${residentName(lead)}`,
      description: `Deleted draft state assessment for ${residentName(lead)}`,
      leadId: row.leadId,
    });
    return null;
  },
});
