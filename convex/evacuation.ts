import { v } from "convex/values";
import { opsMutation as mutation, opsQuery as query } from "./residentServer";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, getCurrentUser } from "./locationScope.ts";
import { staffScope } from "./frontDeskAccess.ts";
import { fail } from "./maintenanceAccess.ts";
import { logAction } from "./auditLog.ts";
import { isFeatureOn, requireFeature } from "./featureGuard.ts";
import { can } from "./permissionGuard.ts";
import {
  ASSISTANCE_LABELS, DRILL_TO_ASSISTANCE, assistanceValidator, compareRoster, validateProfile,
  type Assistance,
} from "./evacuationLogic.ts";

const FEATURE = "evacuation_roster";
const MAX_RESIDENTS = 500;
const MAX_ROOMS = 1000;

const residentName = (l: Doc<"leads">) => `${l.firstName} ${l.lastName}`.trim();
/** Evacuation needs are a care decision; everyone else can view and print the roster. */
const canEdit = (ctx: QueryCtx | MutationCtx, u: Doc<"users">) => can(ctx, u, "evacuation", "edit");

/**
 * Every current resident with their room, evacuation help, mobility needs and code status.
 * Built live from the room board, code status and leave records, so it's never out of date.
 */
export const roster = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const scope = await staffScope(ctx, args.locationId);
    if (!scope) return null;
    const { user, locationId } = scope;
    if (!(await isFeatureOn(ctx, locationId, FEATURE))) return null;
    const [location, residents, rooms, profiles, leaves, lastDrill] = await Promise.all([
      ctx.db.get("locations", locationId),
      ctx.db.query("leads").withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "moved_in")).take(MAX_RESIDENTS),
      ctx.db.query("rooms").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(MAX_ROOMS),
      ctx.db.query("evacuation_profiles").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(MAX_RESIDENTS * 2),
      ctx.db.query("resident_leaves").withIndex("by_location_and_status", (q) => q.eq("locationId", locationId).eq("status", "out")).take(MAX_RESIDENTS),
      ctx.db.query("fire_drills").withIndex("by_location_and_date", (q) => q.eq("locationId", locationId)).order("desc").first(),
    ]);

    const roomByLead = new Map<Id<"leads">, Doc<"rooms">>();
    for (const r of rooms) if (r.currentLeadId) roomByLead.set(r.currentLeadId, r);
    const profileByLead = new Map(profiles.map((p) => [p.leadId, p]));
    const outByLead = new Map(leaves.map((l) => [l.leadId, l]));
    const drillByLead = new Map((lastDrill?.evacuations ?? []).map((e) => [e.leadId, e.ability]));

    const rows = residents.map((r) => {
      const room = roomByLead.get(r._id);
      const profile = profileByLead.get(r._id);
      const drill = drillByLead.get(r._id);
      // Fall back to the last drill so new communities aren't blank on day one
      const assistance: Assistance | null = profile?.assistance ?? (drill ? DRILL_TO_ASSISTANCE[drill] : null);
      const leave = outByLead.get(r._id);
      return {
        leadId: r._id,
        name: residentName(r),
        preferredName: r.preferredName ?? null,
        unit: room?.roomNumber ?? r.unitNumber ?? null,
        floor: room?.floor ?? null,
        wing: room?.wing ?? null,
        assistance,
        assistanceSource: profile ? ("profile" as const) : drill ? ("drill" as const) : null,
        needs: profile?.needs ?? [],
        notes: profile?.notes ?? null,
        mobilityAids: r.mobilityAids ?? null,
        codeStatus: r.advanceDirective ?? null,
        allergies: r.allergies ?? null,
        out: leave ? { kind: leave.kind, destination: leave.destination ?? null } : null,
        updatedAt: profile?.updatedAt ?? null,
        updatedByName: profile?.updatedByName ?? null,
      };
    });
    rows.sort(compareRoster);
    return {
      locationId,
      locationName: location?.name ?? "Community",
      canEdit: await canEdit(ctx, user),
      lastDrillOn: lastDrill?.drillDate ?? null,
      rows,
      truncated: residents.length === MAX_RESIDENTS,
    };
  },
});

/** Records how much help a resident needs to evacuate and anything responders should know. */
export const saveProfile = mutation({
  args: {
    leadId: v.id("leads"),
    assistance: assistanceValidator,
    needs: v.array(v.string()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return fail("UNAUTHENTICATED", "Please sign in");
    const lead = await ctx.db.get("leads", args.leadId);
    if (!lead?.locationId || !user.role || !canAccessLocation(user, lead.locationId)) return fail("FORBIDDEN", "You don't have access to this resident");
    await requireFeature(ctx, lead.locationId, FEATURE);
    if (!(await canEdit(ctx, user))) return fail("FORBIDDEN", "Only nursing, clinical or admin staff can change evacuation needs");
    if (lead.stage !== "moved_in") return fail("BAD_REQUEST", "Only current residents are on the evacuation roster");
    const problem = validateProfile(args);
    if (problem) return fail("BAD_REQUEST", problem);

    const existing = await ctx.db.query("evacuation_profiles").withIndex("by_lead", (q) => q.eq("leadId", args.leadId)).first();
    const fields = {
      assistance: args.assistance,
      needs: args.needs,
      notes: args.notes?.trim() || undefined,
      updatedAt: new Date().toISOString(),
      updatedByName: user.name ?? user.email ?? "Staff",
    };
    if (existing) {
      await ctx.db.patch("evacuation_profiles", existing._id, { ...fields, locationId: lead.locationId });
    } else {
      await ctx.db.insert("evacuation_profiles", { leadId: args.leadId, locationId: lead.locationId, ...fields });
    }
    await logAction(ctx, {
      action: "update", resourceType: "evacuation_profile", resourceId: args.leadId, resourceLabel: residentName(lead),
      before: existing ? { assistance: existing.assistance, needs: existing.needs } : undefined,
      after: { assistance: args.assistance, needs: args.needs },
      description: `Set ${residentName(lead)}'s evacuation help to "${ASSISTANCE_LABELS[args.assistance]}"`,
      leadId: args.leadId,
    });
    return null;
  },
});
