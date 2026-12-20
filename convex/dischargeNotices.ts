import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, getCurrentUser } from "./locationScope";
import { logAction } from "./auditLog";
import {
  DISCHARGE_REASON_LABELS, UTAH_OMBUDSMAN, conferenceDeadline, daysBetween, isFacilityInitiated, isOmbudsmanLate,
  noticeFollowUps, noticeProblem,
} from "./dischargeLogic";
import { can } from "./permissionGuard";


const reasonValidator = v.union(
  v.literal("needs_not_met"), v.literal("health_safety"), v.literal("nonpayment"), v.literal("rules_violation"),
  v.literal("facility_closure"), v.literal("resident_choice"), v.literal("other"),
);
const shortNoticeValidator = v.union(v.literal("urgent_medical"), v.literal("under_30_days"), v.literal("safety_risk"));

function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

async function requireIssuer(ctx: MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) fail("UNAUTHENTICATED", "Please sign in");
  // Discharge notices are a leadership/nursing decision
  if (!(await can(ctx, user, "discharge_notices", "edit"))) fail("FORBIDDEN", "Only leadership and nursing can manage discharge notices");
  return user;
}

async function loadNotice(ctx: MutationCtx, user: Doc<"users">, id: Id<"discharge_notices">) {
  const notice = await ctx.db.get(id);
  if (!notice || !canAccessLocation(user, notice.locationId)) fail("NOT_FOUND", "Notice not found");
  return notice;
}

const today = () => new Date().toISOString().slice(0, 10);

function withDerived(n: Doc<"discharge_notices">, day: string) {
  return {
    ...n,
    reasonLabel: DISCHARGE_REASON_LABELS[n.reason],
    daysNotice: daysBetween(n.noticeDate, n.effectiveDate),
    conferenceDeadline: conferenceDeadline(n.noticeDate),
    facilityInitiated: isFacilityInitiated(n.reason),
    ombudsmanLate: isOmbudsmanLate(n, day),
    followUps: noticeFollowUps(n, day),
  };
}

export const listForLead = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const lead = await ctx.db.get(args.leadId);
    if (!lead || !canAccessLocation(user, lead.locationId)) return null;
    const rows = await ctx.db.query("discharge_notices").withIndex("by_lead", (q) => q.eq("leadId", args.leadId)).order("desc").take(20);
    const location = lead.locationId ? await ctx.db.get(lead.locationId) : null;
    const day = today();
    return {
      canIssue: await can(ctx, user, "discharge_notices", "edit"),
      defaultOmbudsman: UTAH_OMBUDSMAN,
      defaultDeliveredTo: [`${lead.firstName} ${lead.lastName}`, lead.poaName].filter(Boolean).join(" and "),
      facility: { name: location?.name ? `The Abbington at ${location.name}` : "The Abbington", address: location?.address, phone: location?.phone },
      notices: rows.map((n) => withDerived(n, day)),
    };
  },
});

/** Active notices that still need follow-up, for the compliance overview. */
export const listActive = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "discharge_notices", "edit"))) return [];
    const rows = await ctx.db.query("discharge_notices").withIndex("by_status", (q) => q.eq("status", "active")).take(200);
    const day = today();
    return rows
      .filter((n) => canAccessLocation(user, n.locationId) && (!args.locationId || n.locationId === args.locationId))
      .map((n) => withDerived(n, day))
      .sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate));
  },
});

export const create = mutation({
  args: {
    leadId: v.id("leads"),
    reason: reasonValidator,
    reasonDetails: v.string(),
    noticeDate: v.string(),
    effectiveDate: v.string(),
    shortNoticeReason: v.optional(shortNoticeValidator),
    destination: v.optional(v.string()),
    deliveryMethod: v.union(v.literal("hand"), v.literal("certified_mail")),
    deliveredTo: v.string(),
    certifiedMailNumber: v.optional(v.string()),
    ombudsmanContact: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireIssuer(ctx);
    const lead = await ctx.db.get(args.leadId);
    if (!lead || !canAccessLocation(user, lead.locationId)) fail("NOT_FOUND", "Resident not found");
    const problem = noticeProblem(args);
    if (problem) fail("BAD_REQUEST", problem);
    if (!args.ombudsmanContact.trim()) fail("BAD_REQUEST", "The notice must include ombudsman contact information");
    const active = await ctx.db.query("discharge_notices").withIndex("by_lead", (q) => q.eq("leadId", args.leadId)).take(20);
    if (active.some((n) => n.status === "active")) fail("CONFLICT", "This resident already has an active notice. Complete or rescind it first.");
    const residentName = `${lead.firstName} ${lead.lastName}`;
    const id = await ctx.db.insert("discharge_notices", {
      ...args,
      reasonDetails: args.reasonDetails.trim(),
      deliveredTo: args.deliveredTo.trim(),
      destination: args.destination?.trim() || undefined,
      certifiedMailNumber: args.deliveryMethod === "certified_mail" ? args.certifiedMailNumber?.trim() || undefined : undefined,
      // A short-notice reason only matters when the notice is actually short
      shortNoticeReason: daysBetween(args.noticeDate, args.effectiveDate) < 30 ? args.shortNoticeReason : undefined,
      ombudsmanContact: args.ombudsmanContact.trim(),
      locationId: lead.locationId,
      residentName,
      status: "active",
      createdById: user._id,
      createdByName: user.name ?? "Staff",
    });
    await logAction(ctx, {
      action: "discharge_notice.create", resourceType: "discharge_notice", resourceId: id, resourceLabel: residentName,
      description: `Issued a discharge notice effective ${args.effectiveDate} (${DISCHARGE_REASON_LABELS[args.reason]})`, leadId: args.leadId,
    });
    return id;
  },
});

export const recordOmbudsmanCopy = mutation({
  args: { id: v.id("discharge_notices"), method: v.union(v.literal("email"), v.literal("fax")) },
  handler: async (ctx, args) => {
    const user = await requireIssuer(ctx);
    const n = await loadNotice(ctx, user, args.id);
    await ctx.db.patch(n._id, { ombudsmanSentAt: new Date().toISOString(), ombudsmanMethod: args.method });
    await logAction(ctx, {
      action: "discharge_notice.ombudsman", resourceType: "discharge_notice", resourceId: n._id, resourceLabel: n.residentName,
      description: `Sent the ombudsman a copy of the discharge notice by ${args.method}`, leadId: n.leadId,
    });
  },
});

export const recordConference = mutation({
  args: {
    id: v.id("discharge_notices"),
    requestedDate: v.optional(v.string()),
    heldDate: v.optional(v.string()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireIssuer(ctx);
    const n = await loadNotice(ctx, user, args.id);
    const requested = args.requestedDate ?? n.conferenceRequestedDate;
    if (args.heldDate && !requested) fail("BAD_REQUEST", "Record when the conference was requested first");
    if (requested && requested < n.noticeDate) fail("BAD_REQUEST", "The request cannot be before the notice date");
    if (args.heldDate && requested && args.heldDate < requested) fail("BAD_REQUEST", "The conference cannot be before it was requested");
    await ctx.db.patch(n._id, {
      conferenceRequestedDate: requested,
      conferenceHeldDate: args.heldDate ?? n.conferenceHeldDate,
      conferenceNotes: args.notes?.trim() || n.conferenceNotes,
    });
    await logAction(ctx, {
      action: "discharge_notice.conference", resourceType: "discharge_notice", resourceId: n._id, resourceLabel: n.residentName,
      description: args.heldDate ? `Held the discharge conference on ${args.heldDate}` : `Conference requested on ${requested}`, leadId: n.leadId,
    });
  },
});

export const recordTransition = mutation({
  args: { id: v.id("discharge_notices"), notes: v.string() },
  handler: async (ctx, args) => {
    const user = await requireIssuer(ctx);
    const n = await loadNotice(ctx, user, args.id);
    if (!args.notes.trim()) fail("BAD_REQUEST", "Describe how the resident was prepared for the move");
    await ctx.db.patch(n._id, { transitionPrepDone: true, transitionNotes: args.notes.trim() });
  },
});

export const setStatus = mutation({
  args: { id: v.id("discharge_notices"), status: v.union(v.literal("completed"), v.literal("rescinded")) },
  handler: async (ctx, args) => {
    const user = await requireIssuer(ctx);
    const n = await loadNotice(ctx, user, args.id);
    if (n.status !== "active") fail("BAD_REQUEST", "This notice is already closed");
    if (args.status === "completed" && !n.transitionPrepDone) fail("BAD_REQUEST", "Document the transition preparation before completing");
    await ctx.db.patch(n._id, { status: args.status });
    await logAction(ctx, {
      action: `discharge_notice.${args.status}`, resourceType: "discharge_notice", resourceId: n._id, resourceLabel: n.residentName,
      description: args.status === "completed" ? "Completed the discharge" : "Rescinded the discharge notice", leadId: n.leadId,
    });
  },
});
