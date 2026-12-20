import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";
import { fail } from "./maintenanceAccess.ts";
import { can } from "./permissionGuard.ts";
import { logAction } from "./auditLog.ts";
import { CODE_STATUS_SHORT } from "./codeStatusLogic.ts";
import {
  HOURLY_LIMIT, MAX_INCIDENT_DAYS, MAX_SCHEDULE_DAYS, clampDays, factLines, hourKey, parseToolArgs, searchResidents,
  type AssistantAccess, type ToolName,
} from "./assistantLogic.ts";

const MAX_RESIDENTS = 500;
const MAX_LIST = 40;

async function accessFor(ctx: QueryCtx, user: Doc<"users">): Promise<AssistantAccess> {
  const [notes, meds, incidents] = await Promise.all([
    can(ctx, user, "clinical_notes", "edit"),
    can(ctx, user, "pharmacy_orders", "edit"),
    can(ctx, user, "incidents", "edit"),
  ]);
  return { clinical: notes || meds, incidents };
}

/**
 * Checks the Claude permission and community, and counts one use against the hourly limit.
 * Shared by the chat and the drafting buttons so both draw from the same allowance.
 */
export async function chargeClaudeUse(ctx: MutationCtx, requested: Id<"locations"> | undefined) {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Please sign in");
  if (!(await can(ctx, user, "ai_assistant", "edit"))) return fail("FORBIDDEN", "You don't have access to Claude");
  const locationId = await resolveLocation(ctx, user, requested);
  if (!locationId) return fail("FORBIDDEN", "You don't have access to that community");

  const hour = hourKey(new Date().toISOString());
  const usage = await ctx.db.query("assistant_usage").withIndex("by_user_and_hour", (q) => q.eq("userId", user._id).eq("hour", hour)).first();
  if (usage && usage.count >= HOURLY_LIMIT) return fail("BAD_REQUEST", `You've used Claude ${HOURLY_LIMIT} times this hour. Please try again a little later.`);
  if (usage) await ctx.db.patch("assistant_usage", usage._id, { count: usage.count + 1 });
  else await ctx.db.insert("assistant_usage", { userId: user._id, hour, count: 1 });
  return { user, locationId };
}

/** Checks access and the hourly limit, and counts the question. Called once per question. */
export const start = internalMutation({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const { user, locationId } = await chargeClaudeUse(ctx, args.locationId);
    const location = await ctx.db.get("locations", locationId);
    return {
      locationId,
      locationName: location?.name ?? "the community",
      userName: user.name ?? "Staff",
      role: user.role ?? "staff",
      access: await accessFor(ctx, user),
    };
  },
});

/** Records which residents the assistant looked up, so health-data access shows in the Audit Log. */
export const logLookups = internalMutation({
  args: { residents: v.array(v.object({ leadId: v.id("leads"), name: v.string() })), question: v.string() },
  handler: async (ctx, args) => {
    const seen = new Set<string>();
    for (const r of args.residents.slice(0, 20)) {
      if (seen.has(r.leadId)) continue;
      seen.add(r.leadId);
      await logAction(ctx, {
        action: "view", resourceType: "ai_assistant", resourceId: r.leadId, resourceLabel: r.name, leadId: r.leadId,
        description: `Staff assistant looked up ${r.name}: "${args.question.slice(0, 120)}"`,
      });
    }
    return null;
  },
});

const fullName = (l: Doc<"leads">) => `${l.firstName} ${l.lastName}`.trim();

const residentsAt = async (ctx: QueryCtx, locationId: Id<"locations">) =>
  (await ctx.db.query("leads").withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "moved_in")).take(MAX_RESIDENTS))
    .map((l) => ({ lead: l, name: fullName(l), preferredName: l.preferredName ?? null, unitNumber: l.unitNumber ?? null }));

type Found = { leadId: Id<"leads">; name: string };
type ToolResult = { text: string; residents: Found[] };

const noAccess = (what: string): ToolResult => ({ text: `NO ACCESS: this staff member isn't allowed to see ${what}.`, residents: [] });

/** One resident by name or unit, or a message asking which one / saying nobody matched. */
async function pickOne(ctx: QueryCtx, locationId: Id<"locations">, name: string | undefined) {
  if (!name?.trim()) return { error: "Please name a resident or unit." } as const;
  const matches = searchResidents(await residentsAt(ctx, locationId), name);
  if (matches.length === 0) return { error: `No current resident matches "${name}".` } as const;
  if (matches.length > 1) {
    return { error: `Several residents match "${name}": ${matches.slice(0, 10).map((m) => `${m.name}${m.unitNumber ? ` (unit ${m.unitNumber})` : ""}`).join(", ")}. Ask which one.` } as const;
  }
  return { resident: matches[0] } as const;
}

async function findResidents(ctx: QueryCtx, locationId: Id<"locations">, search: string | undefined): Promise<ToolResult> {
  const all = await residentsAt(ctx, locationId);
  const matches = searchResidents(all, search ?? "").sort((a, b) => a.name.localeCompare(b.name));
  if (matches.length === 0) return { text: search ? `No current resident matches "${search}".` : "No current residents.", residents: [] };
  const lines = matches.slice(0, MAX_LIST).map((m) =>
    [m.name, m.preferredName && `goes by ${m.preferredName}`, m.unitNumber && `unit ${m.unitNumber}`, m.lead.careLevel, `code status ${CODE_STATUS_SHORT[m.lead.advanceDirective ?? "unknown"]}`]
      .filter(Boolean).join(" | "),
  );
  const more = matches.length > MAX_LIST ? `\n...and ${matches.length - MAX_LIST} more. Ask for a narrower search.` : "";
  return { text: `${matches.length} current resident(s):\n${lines.join("\n")}${more}`, residents: [] };
}

async function residentDetails(ctx: QueryCtx, locationId: Id<"locations">, access: AssistantAccess, name: string | undefined): Promise<ToolResult> {
  const pick = await pickOne(ctx, locationId, name);
  if ("error" in pick) return { text: pick.error ?? "", residents: [] };
  const l = pick.resident.lead;
  const basics = factLines([
    ["Name", fullName(l)], ["Preferred name", l.preferredName], ["Unit", l.unitNumber], ["Care level", l.careLevel],
    ["Move-in date", l.moveInDate], ["Code status", CODE_STATUS_SHORT[l.advanceDirective ?? "unknown"]],
    ["Diet", l.dietaryRestrictions], ["Allergies", l.allergies], ["Mobility aids", l.mobilityAids], ["Transport needs", l.transportNeeds],
    ["Hobbies", l.hobbies], ["Primary physician", l.primaryPhysician], ["Home health", l.homeHealthAgency], ["Hospice", l.hospiceAgency],
    ["Preferred hospital", l.hospitalPreference], ["POA", l.poaName && `${l.poaName}${l.poaRelationship ? ` (${l.poaRelationship})` : ""}${l.poaPhone ? `, ${l.poaPhone}` : ""}`],
  ]);
  let clinical = "\n(Diagnoses, medications and vitals hidden: this staff member doesn't have clinical access.)";
  if (access.clinical) {
    const [meds, vitals] = await Promise.all([
      ctx.db.query("medications").withIndex("by_lead_and_active", (q) => q.eq("leadId", l._id).eq("isActive", true)).take(MAX_LIST),
      ctx.db.query("vitals").withIndex("by_lead_and_recorded", (q) => q.eq("leadId", l._id)).order("desc").first(),
    ]);
    const medText = meds.length
      ? meds.map((m) => `- ${[m.name, m.dose, m.frequency, m.type === "prn" ? "(PRN)" : ""].filter(Boolean).join(" ")}`).join("\n")
      : "None on file";
    const vitalText = vitals
      ? factLines([
          ["Recorded", vitals.recordedAt], ["Blood pressure", vitals.systolic && vitals.diastolic ? `${vitals.systolic}/${vitals.diastolic}` : undefined],
          ["Pulse", vitals.pulse], ["Oxygen", vitals.oxygenSat && `${vitals.oxygenSat}%`], ["Temperature", vitals.temperature && `${vitals.temperature} F`],
          ["Weight", vitals.weight && `${vitals.weight} lbs`], ["Glucose", vitals.glucose],
        ])
      : "None on file";
    clinical = `\nDiagnoses: ${l.diagnoses?.trim() || "None on file"}\nActive medications:\n${medText}\nLatest vitals:\n${vitalText}`;
  }
  return { text: `${basics}${clinical}`, residents: [{ leadId: l._id, name: fullName(l) }] };
}

async function upcomingAppointments(ctx: QueryCtx, locationId: Id<"locations">, days: number | undefined, name: string | undefined): Promise<ToolResult> {
  let only: Found | null = null;
  if (name?.trim()) {
    const pick = await pickOne(ctx, locationId, name);
    if ("error" in pick) return { text: pick.error ?? "", residents: [] };
    only = { leadId: pick.resident.lead._id, name: pick.resident.name };
  }
  const span = clampDays(days, 7, MAX_SCHEDULE_DAYS);
  const now = new Date();
  const end = new Date(now.getTime() + span * 86_400_000).toISOString();
  const appts = await ctx.db
    .query("appointments")
    .withIndex("by_location_and_start", (q) => q.eq("locationId", locationId).gte("startTime", now.toISOString()).lt("startTime", end))
    .take(200);
  const residents = new Map((await residentsAt(ctx, locationId)).map((r) => [r.lead._id, r.name]));
  const rows = appts.filter((a) => a.status === "scheduled" && a.leadId && residents.has(a.leadId) && (!only || a.leadId === only.leadId));
  if (rows.length === 0) return { text: `No scheduled resident appointments in the next ${span} day(s)${only ? ` for ${only.name}` : ""}.`, residents: [] };
  const lines = rows.slice(0, MAX_LIST).map((a) =>
    [a.startTime, residents.get(a.leadId!), a.title, a.providerName, a.location, a.reason].filter(Boolean).join(" | "),
  );
  return { text: `${rows.length} appointment(s) in the next ${span} day(s):\n${lines.join("\n")}`, residents: only ? [only] : [] };
}

async function recentIncidents(ctx: QueryCtx, locationId: Id<"locations">, access: AssistantAccess, days: number | undefined, name: string | undefined): Promise<ToolResult> {
  if (!access.incidents) return noAccess("incident reports");
  let only: Found | null = null;
  if (name?.trim()) {
    const pick = await pickOne(ctx, locationId, name);
    if ("error" in pick) return { text: pick.error ?? "", residents: [] };
    only = { leadId: pick.resident.lead._id, name: pick.resident.name };
  }
  const span = clampDays(days, 14, MAX_INCIDENT_DAYS);
  const since = new Date(Date.now() - span * 86_400_000).toISOString().slice(0, 10);
  const rows = (await ctx.db
    .query("incidents")
    .withIndex("by_location_and_date", (q) => q.eq("locationId", locationId).gte("incidentDate", since))
    .order("desc")
    .take(100)).filter((i) => !only || i.leadId === only.leadId);
  if (rows.length === 0) return { text: `No incident reports in the last ${span} day(s)${only ? ` for ${only.name}` : ""}.`, residents: [] };
  const lines = rows.slice(0, MAX_LIST).map((i) =>
    [i.incidentDate, i.residentName ?? "No resident", i.incidentType.replace(/_/g, " "), `severity ${i.severity}`, `status ${i.status.replace(/_/g, " ")}`,
      i.injuryOccurred ? "injury" : "", i.description.slice(0, 200)].filter(Boolean).join(" | "),
  );
  return { text: `${rows.length} incident report(s) in the last ${span} day(s):\n${lines.join("\n")}`, residents: only ? [only] : [] };
}

/** Runs one assistant lookup as the signed-in person, rechecking their access every time. */
export const runTool = internalQuery({
  args: { locationId: v.id("locations"), tool: v.string(), rawArgs: v.string() },
  handler: async (ctx, args): Promise<ToolResult> => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "ai_assistant", "edit"))) return noAccess("this information");
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return noAccess("this community");
    const access = await accessFor(ctx, user);
    const a = parseToolArgs(args.rawArgs);
    switch (args.tool as ToolName) {
      case "find_residents": return findResidents(ctx, locationId, a.search);
      case "resident_details": return residentDetails(ctx, locationId, access, a.name);
      case "upcoming_appointments": return upcomingAppointments(ctx, locationId, a.days, a.name);
      case "recent_incidents": return recentIncidents(ctx, locationId, access, a.days, a.name);
      default: return { text: "Unknown tool.", residents: [] };
    }
  },
});
