import { v, ConvexError } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, getCurrentUser } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { can } from "./permissionGuard.ts";
import { notifyClinicalStaff } from "./physicianOrders.ts";
import { NURSE_ROLES } from "./medOversightLogic.ts";
import { MED_ASSIST_LEVELS } from "./medAssistLogic.ts";

const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};

export const medAssistValidator = v.union(v.literal("self_administer"), v.literal("self_direct"), v.literal("family"), v.literal("total_assist"));

async function requireResident(ctx: Parameters<typeof getCurrentUser>[0], leadId: Id<"leads">) {
  const user = await getCurrentUser(ctx);
  if (!user) fail("UNAUTHENTICATED", "Not signed in");
  const lead = await ctx.db.get(leadId);
  if (!lead) fail("NOT_FOUND", "Resident not found");
  if (!canAccessLocation(user!, lead!.locationId)) fail("FORBIDDEN", "This resident is at another community");
  return { user: user!, lead: lead! };
}

/** Set the resident's Utah medication assistance level. Nurses and med oversight leads only. */
export const setLevel = mutation({
  args: { leadId: v.id("leads"), level: medAssistValidator, familyWaiverOnFile: v.boolean() },
  handler: async (ctx, args) => {
    const { user, lead } = await requireResident(ctx, args.leadId);
    if (!(await can(ctx, user, "med_oversight", "manage"))) fail("FORBIDDEN", "Only nursing can set the medication assistance level");
    const before = { level: lead.medAssistanceLevel ?? null, familyWaiverOnFile: lead.familyWaiverOnFile ?? null };
    const familyWaiverOnFile = args.level === "family" ? args.familyWaiverOnFile : undefined;
    await ctx.db.patch(lead._id, { medAssistanceLevel: args.level, familyWaiverOnFile });
    await logAction(ctx, {
      action: "med_assist.level_set", resourceType: "resident", resourceId: lead._id, resourceLabel: `${lead.firstName} ${lead.lastName}`,
      before, after: { level: args.level, familyWaiverOnFile: familyWaiverOnFile ?? null },
      description: `Medication assistance level set to ${MED_ASSIST_LEVELS[args.level].label}${args.level === "family" ? (args.familyWaiverOnFile ? " (waiver on file)" : " (waiver missing)") : ""}`,
      leadId: lead._id,
    });
    return null;
  },
});

/** Med Pass header info per resident: level and pending co-signs (change-alert banner). */
export const passAlerts = query({
  args: { leadIds: v.array(v.id("leads")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return {};
    const out: Record<string, { level: string | null; waiverOnFile: boolean; pendingCosigns: { medName: string; summary: string; enteredAt: string }[] }> = {};
    for (const leadId of args.leadIds.slice(0, 300)) {
      const lead = await ctx.db.get(leadId);
      if (!lead || !canAccessLocation(user, lead.locationId)) continue;
      const pending = (await ctx.db.query("med_cosigns").withIndex("by_lead_and_entered", (q) => q.eq("leadId", leadId)).order("desc").take(20))
        .filter((c) => c.status === "pending");
      out[leadId] = {
        level: lead.medAssistanceLevel ?? null,
        waiverOnFile: !!lead.familyWaiverOnFile,
        pendingCosigns: pending.map((c) => ({ medName: c.medName, summary: c.summary, enteredAt: c.enteredAt })),
      };
    }
    return out;
  },
});

/**
 * One click from Med Pass: files a medication_error incident pre-filled from the dose, tells the RN,
 * and audit logs it. Quality Assurance counts medication_error incidents each quarter.
 */
export const reportMedError = mutation({
  args: {
    leadId: v.id("leads"),
    medicationId: v.id("medications"),
    date: v.string(),
    timeWindow: v.string(),
    description: v.string(),
    severity: v.union(v.literal("low"), v.literal("moderate"), v.literal("high"), v.literal("critical")),
  },
  handler: async (ctx, args): Promise<Id<"incidents">> => {
    const { user, lead } = await requireResident(ctx, args.leadId);
    // Whoever passes meds must be able to report their own errors, even without full incident access
    if (!(await can(ctx, user, "incidents", "edit")) && !(await can(ctx, user, "med_safety", "edit"))) {
      fail("FORBIDDEN", "You can't report medication errors");
    }
    const med = await ctx.db.get(args.medicationId);
    if (!med || med.leadId !== lead._id) fail("BAD_REQUEST", "That medication isn't on this resident's chart");
    const what = args.description.trim();
    if (!what) fail("BAD_REQUEST", "Describe what happened");
    const residentName = `${lead.firstName} ${lead.lastName}`;
    const medLabel = `${med!.name} ${med!.dose}`;
    const id = await ctx.db.insert("incidents", {
      leadId: lead._id, locationId: lead.locationId, residentName,
      incidentType: "medication_error", severity: args.severity, status: "open",
      incidentDate: args.date, incidentTime: new Date().toTimeString().slice(0, 5),
      location: "Med pass",
      description: `${medLabel} · ${args.timeWindow} dose on ${args.date}. ${what}`.slice(0, 4000),
      createdBy: user._id,
    });
    await notifyClinicalStaff(ctx, lead.locationId, {
      title: `Medication error: ${residentName}`,
      body: `${medLabel} (${args.timeWindow}). Reported by ${user.name ?? "staff"}. Review the incident.`,
      leadId: lead._id, roles: NURSE_ROLES,
    });
    await logAction(ctx, {
      action: "incident.med_error", resourceType: "incident", resourceId: id, resourceLabel: residentName,
      description: `Medication error reported from Med Pass: ${medLabel}, ${args.timeWindow} on ${args.date}`,
      after: { severity: args.severity, medicationId: args.medicationId }, leadId: lead._id,
    });
    return id;
  },
});
