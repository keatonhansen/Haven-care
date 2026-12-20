import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, canAccessLocation, isCorporate } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { can, requireLevel } from "./permissionGuard.ts";
import type { Level } from "./permissionsLogic.ts";
import { notifyClinicalStaff } from "./physicianOrders.ts";
import { isValidDate } from "./clinicalReviewLogic.ts";
import {
  COSIGN_HOURS, COSIGN_ROLES, FRIDGE_MAX_F, FRIDGE_MIN_F, dispositionMissing, fridgeInRange, isValidTemp,
  medReviewDue, needsCosign, type MedReviewDue,
} from "./medOversightLogic.ts";

const SUPERVISOR_ROLES = new Set(["admin", "nursing", "clinical"]);
const MAX_TEXT = 2000;

const dispositionValidator = v.union(
  v.literal("sent_with_resident"), v.literal("returned_to_family"), v.literal("returned_to_pharmacy"), v.literal("destroyed"),
);

function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

const clip = (s: string | undefined) => (s?.trim() ? s.trim().slice(0, MAX_TEXT) : undefined);
const residentName = (lead: Doc<"leads">) => `${lead.firstName} ${lead.lastName}`.trim();
const userName = (u: Doc<"users">) => u.name ?? u.email ?? "Staff";

/** Co-signing is a license rule (RN / pharmacist), so it stays on a fixed role set. */
async function requireCosignRole(ctx: QueryCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) fail("UNAUTHENTICATED", "Not signed in");
  if (!user.role || !COSIGN_ROLES.has(user.role)) fail("FORBIDDEN", "You don't have permission to do this");
  return user;
}

async function requireMedLevel(ctx: QueryCtx, need: Level) {
  const user = await getCurrentUser(ctx);
  if (!user) fail("UNAUTHENTICATED", "Not signed in");
  await requireLevel(ctx, user, "med_oversight", need, "You don't have permission to do this");
  return user;
}

async function requireResident(ctx: QueryCtx, leadId: Id<"leads">, need: Level) {
  const user = await requireMedLevel(ctx, need);
  const lead = await ctx.db.get(leadId);
  if (!lead || !canAccessLocation(user, lead.locationId)) fail("NOT_FOUND", "Resident not found");
  return { user, lead };
}

// ─── Nurse co-sign (called from medication mutations) ────────────────────────

/**
 * Queue a co-sign when someone other than a nurse adds or changes a medication.
 * Nurses' own entries need no second signature.
 */
export async function queueCosign(
  ctx: MutationCtx,
  user: Doc<"users">,
  med: Pick<Doc<"medications">, "_id" | "leadId" | "name" | "dose">,
  action: Doc<"med_cosigns">["action"],
  summary: string,
) {
  if (!needsCosign(user.role)) return;
  const lead = await ctx.db.get(med.leadId);
  await ctx.db.insert("med_cosigns", {
    medicationId: med._id,
    leadId: med.leadId,
    locationId: lead?.locationId,
    action,
    medName: `${med.name} ${med.dose}`.trim(),
    summary: summary.slice(0, MAX_TEXT),
    enteredAt: new Date().toISOString(),
    enteredBy: user._id,
    enteredByName: userName(user),
    status: "pending",
  });
  await notifyClinicalStaff(ctx, lead?.locationId, {
    title: "Medication change needs nurse co-sign",
    body: `${userName(user)} ${action} ${med.name} for ${lead ? residentName(lead) : "a resident"}. Co-sign within ${COSIGN_HOURS} hours.`,
    leadId: med.leadId,
    roles: new Set(["nursing", "clinical"]),
  });
}

export type CosignRow = Doc<"med_cosigns"> & { residentName: string; unitNumber: string | null };

/** Pending co-signs plus the latest signed ones for the user's communities. */
export const listCosigns = query({
  args: {},
  handler: async (ctx): Promise<{ pending: CosignRow[]; signed: CosignRow[]; canSign: boolean } | null> => {
    const user = await getCurrentUser(ctx);
    if (!user?.role || !(await can(ctx, user, "med_oversight", "edit"))) return null;
    const [pending, signed] = await Promise.all([
      ctx.db.query("med_cosigns").withIndex("by_status_and_entered", (q) => q.eq("status", "pending")).order("asc").take(300),
      ctx.db.query("med_cosigns").withIndex("by_status_and_entered", (q) => q.eq("status", "signed")).order("desc").take(100),
    ]);
    const visible = (rows: Doc<"med_cosigns">[]) => rows.filter((r) => canAccessLocation(user, r.locationId));
    const rows = [...visible(pending), ...visible(signed).slice(0, 25)];
    const leads = new Map<Id<"leads">, Doc<"leads"> | null>();
    for (const id of new Set(rows.map((r) => r.leadId))) leads.set(id, await ctx.db.get(id));
    const decorate = (r: Doc<"med_cosigns">): CosignRow => {
      const lead = leads.get(r.leadId);
      return { ...r, residentName: lead ? residentName(lead) : "Unknown resident", unitNumber: lead?.unitNumber ?? null };
    };
    return {
      pending: visible(pending).map(decorate),
      signed: visible(signed).slice(0, 25).map(decorate),
      canSign: COSIGN_ROLES.has(user.role),
    };
  },
});

export const cosign = mutation({
  args: { ids: v.array(v.id("med_cosigns")), signerName: v.string(), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireCosignRole(ctx);
    const name = args.signerName.trim();
    if (!name) fail("BAD_REQUEST", "Type your full name to sign");
    if (args.ids.length === 0 || args.ids.length > 50) fail("BAD_REQUEST", "Pick between 1 and 50 entries");
    const now = new Date().toISOString();
    for (const id of args.ids) {
      const row = await ctx.db.get(id);
      if (!row || !canAccessLocation(user, row.locationId)) fail("NOT_FOUND", "Entry not found");
      if (row.status === "signed") continue;
      if (row.enteredBy === user._id) fail("BAD_REQUEST", "A different nurse must co-sign your own entry");
      await ctx.db.patch(id, { status: "signed", signedAt: now, signedBy: user._id, signerName: name, signNote: clip(args.note) });
      await logAction(ctx, {
        action: "medication.cosigned", resourceType: "medication", resourceId: row.medicationId,
        resourceLabel: row.medName, description: `Nurse co-signed: ${row.action} ${row.medName} (${row.summary})`, leadId: row.leadId,
      });
    }
  },
});

// ─── Resident medication oversight ───────────────────────────────────────────

export const forResident = query({
  args: { leadId: v.id("leads"), today: v.string() },
  handler: async (ctx, args): Promise<{
    reviews: Doc<"med_reviews">[];
    due: MedReviewDue;
    pendingCosigns: Doc<"med_cosigns">[];
    dispositions: Doc<"med_dispositions">[];
    activeMeds: Doc<"medications">[];
    residentName: string;
    stage: Doc<"leads">["stage"];
    canReview: boolean;
    canCosign: boolean;
    myId: Id<"users">;
  } | null> => {
    const user = await getCurrentUser(ctx);
    if (!user?.role || !(await can(ctx, user, "med_oversight", "edit"))) return null;
    const lead = await ctx.db.get(args.leadId);
    if (!lead || !canAccessLocation(user, lead.locationId)) return null;
    if (!isValidDate(args.today)) fail("BAD_REQUEST", "Date must be YYYY-MM-DD");
    const [reviews, cosigns, dispositions, activeMeds] = await Promise.all([
      ctx.db.query("med_reviews").withIndex("by_lead_and_date", (q) => q.eq("leadId", args.leadId)).order("desc").take(20),
      ctx.db.query("med_cosigns").withIndex("by_lead_and_entered", (q) => q.eq("leadId", args.leadId)).order("desc").take(50),
      ctx.db.query("med_dispositions").withIndex("by_lead", (q) => q.eq("leadId", args.leadId)).take(200),
      ctx.db.query("medications").withIndex("by_lead_and_active", (q) => q.eq("leadId", args.leadId).eq("isActive", true)).take(200),
    ]);
    return {
      reviews,
      due: medReviewDue({ moveInDate: lead.moveInDate ?? null, lastReviewDate: reviews[0]?.reviewDate ?? null, today: args.today }),
      pendingCosigns: cosigns.filter((c) => c.status === "pending"),
      dispositions: dispositions.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
      activeMeds,
      residentName: residentName(lead),
      stage: lead.stage,
      canReview: await can(ctx, user, "med_oversight", "manage"),
      canCosign: COSIGN_ROLES.has(user.role),
      myId: user._id,
    };
  },
});

export const addReview = mutation({
  args: {
    leadId: v.id("leads"),
    reviewDate: v.string(),
    reviewerName: v.string(),
    reviewerCredential: v.union(v.literal("rn"), v.literal("pharmacist")),
    findings: v.string(),
    recommendations: v.optional(v.string()),
    physicianNotified: v.boolean(),
  },
  handler: async (ctx, args) => {
    const { user, lead } = await requireResident(ctx, args.leadId, "manage");
    if (!isValidDate(args.reviewDate)) fail("BAD_REQUEST", "Review date must be YYYY-MM-DD");
    if (args.reviewDate > new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)) fail("BAD_REQUEST", "Review date can't be in the future");
    const reviewerName = args.reviewerName.trim();
    const findings = clip(args.findings);
    if (!reviewerName) fail("BAD_REQUEST", "Add the reviewer's name");
    if (!findings) fail("BAD_REQUEST", "Describe what the review found (\"No concerns\" is fine)");
    const meds = await ctx.db.query("medications").withIndex("by_lead_and_active", (q) => q.eq("leadId", args.leadId).eq("isActive", true)).take(200);
    const id = await ctx.db.insert("med_reviews", {
      leadId: args.leadId, locationId: lead.locationId, reviewDate: args.reviewDate, reviewerName: reviewerName.slice(0, 200),
      reviewerCredential: args.reviewerCredential, medCount: meds.length, findings, recommendations: clip(args.recommendations),
      physicianNotified: args.physicianNotified, createdBy: user._id,
    });
    await logAction(ctx, {
      action: "medication.review", resourceType: "med_review", resourceId: id, resourceLabel: `Medication review · ${residentName(lead)}`,
      description: `${args.reviewerCredential === "rn" ? "RN" : "Pharmacist"} medication review by ${reviewerName} (${meds.length} active meds)`,
      leadId: args.leadId,
    });
    return id;
  },
});

/** Record what happened to a medication at discharge. Also takes it off the eMAR. */
export const recordDisposition = mutation({
  args: {
    leadId: v.id("leads"),
    medicationId: v.optional(v.id("medications")),
    medName: v.string(),
    quantity: v.string(),
    disposition: dispositionValidator,
    receivedBy: v.optional(v.string()),
    witnessName: v.optional(v.string()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user, lead } = await requireResident(ctx, args.leadId, "edit");
    const med = args.medicationId ? await ctx.db.get(args.medicationId) : null;
    if (args.medicationId && (!med || med.leadId !== args.leadId)) fail("NOT_FOUND", "Medication not found");
    const medName = (med ? `${med.name} ${med.dose}` : args.medName).trim();
    if (!medName) fail("BAD_REQUEST", "Add the medication name");
    const missing = dispositionMissing({
      disposition: args.disposition, quantity: args.quantity, receivedBy: args.receivedBy ?? "",
      witnessName: args.witnessName ?? "", isControlled: !!med?.isControlled,
    });
    if (missing.length > 0) fail("BAD_REQUEST", `Missing: ${missing.join(", ")}`);
    const id = await ctx.db.insert("med_dispositions", {
      leadId: args.leadId, locationId: lead.locationId, medicationId: med?._id, medName: medName.slice(0, 200),
      quantity: args.quantity.trim().slice(0, 100), disposition: args.disposition, receivedBy: clip(args.receivedBy),
      witnessName: clip(args.witnessName), notes: clip(args.notes), recordedAt: new Date().toISOString(),
      recordedBy: user._id, recordedByName: userName(user),
    });
    if (med?.isActive) await ctx.db.patch(med._id, { isActive: false, endDate: new Date().toISOString().slice(0, 10) });
    await logAction(ctx, {
      action: "medication.disposition", resourceType: "medication", resourceId: med?._id ?? id, resourceLabel: medName,
      description: `Discharge: ${medName} (${args.quantity.trim()}) ${args.disposition.replace(/_/g, " ")}`, leadId: args.leadId,
    });
    return id;
  },
});

// ─── Fridge temperature log ──────────────────────────────────────────────────

function pickLocation(user: Doc<"users">, locationId: Id<"locations"> | undefined): Id<"locations"> {
  const id = locationId ?? user.locationId;
  if (!id) fail("BAD_REQUEST", "Pick a community");
  if (!canAccessLocation(user, id)) fail("FORBIDDEN", "That community isn't yours");
  return id;
}

export const listFridgeTemps = query({
  args: { locationId: v.optional(v.id("locations")), sinceIso: v.string() },
  handler: async (ctx, args): Promise<{ readings: Doc<"fridge_temps">[]; fridges: string[]; locationId: Id<"locations"> | null; isCorporate: boolean } | null> => {
    const user = await getCurrentUser(ctx);
    if (!user?.role || !(await can(ctx, user, "med_oversight", "edit"))) return null;
    const fallback = isCorporate(user) && !args.locationId && !user.locationId ? (await ctx.db.query("locations").first())?._id : undefined;
    const locationId = args.locationId ?? user.locationId ?? fallback ?? null;
    if (!locationId || !canAccessLocation(user, locationId)) return { readings: [], fridges: [], locationId: null, isCorporate: isCorporate(user) };
    const readings = await ctx.db
      .query("fridge_temps")
      .withIndex("by_location_and_reading", (q) => q.eq("locationId", locationId).gte("readingAt", args.sinceIso))
      .order("desc")
      .take(500);
    // Fridge names used before, so staff pick from a list instead of retyping
    const recent = readings.length > 0 ? readings : await ctx.db
      .query("fridge_temps").withIndex("by_location_and_reading", (q) => q.eq("locationId", locationId)).order("desc").take(50);
    return { readings, fridges: [...new Set(recent.map((r) => r.fridgeName))].sort(), locationId, isCorporate: isCorporate(user) };
  },
});

export const recordFridgeTemp = mutation({
  args: {
    locationId: v.optional(v.id("locations")),
    fridgeName: v.string(),
    readingAt: v.string(),
    tempF: v.number(),
    actionTaken: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireMedLevel(ctx, "edit");
    const locationId = pickLocation(user, args.locationId);
    const fridgeName = args.fridgeName.trim().slice(0, 100);
    if (!fridgeName) fail("BAD_REQUEST", "Name the refrigerator, e.g. \"Med room fridge\"");
    if (!isValidTemp(args.tempF)) fail("BAD_REQUEST", "Enter the temperature in °F");
    const at = new Date(args.readingAt);
    if (Number.isNaN(at.getTime())) fail("BAD_REQUEST", "Invalid reading time");
    if (at.getTime() > Date.now() + 5 * 60_000) fail("BAD_REQUEST", "Reading time can't be in the future");
    const inRange = fridgeInRange(args.tempF);
    const actionTaken = clip(args.actionTaken);
    if (!inRange && !actionTaken) fail("BAD_REQUEST", `Out of range (${FRIDGE_MIN_F}–${FRIDGE_MAX_F} °F). Describe what you did.`);
    const tempF = Math.round(args.tempF * 10) / 10;
    const id = await ctx.db.insert("fridge_temps", {
      locationId, fridgeName, readingAt: at.toISOString(), tempF, inRange, actionTaken, recordedBy: user._id, recordedByName: userName(user),
    });
    if (!inRange) {
      await notifyClinicalStaff(ctx, locationId, {
        title: "Medication fridge out of range",
        body: `${fridgeName} read ${tempF} °F (safe range ${FRIDGE_MIN_F}–${FRIDGE_MAX_F} °F). Action: ${actionTaken}`,
        roles: SUPERVISOR_ROLES,
      });
    }
    return { id, inRange };
  },
});
