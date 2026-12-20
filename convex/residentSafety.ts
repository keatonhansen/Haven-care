import { v } from "convex/values";
import { query } from "./_generated/server";
import { canAccessLocation, getCurrentUser } from "./locationScope.ts";
import { can } from "./permissionGuard.ts";
import { DRILL_TO_ASSISTANCE, type Assistance } from "./evacuationLogic.ts";
import { buildSafetySummary, latestFallRisk, type SafetySummary } from "./residentSafetyLogic.ts";

// Enough to find the latest fall-risk assessment; older ones don't change the header
const RECENT_ASSESSMENTS = 50;

/**
 * The safety facts pinned to the top of every resident page: code status, allergies, diet,
 * fall risk, mobility and evacuation help. Each one is recorded, missing, or hidden for the
 * viewer's role, following the same rules as the pages those facts come from.
 */
export const forResident = query({
  args: { leadId: v.string() },
  handler: async (ctx, args): Promise<{ summary: SafetySummary; room: string | null } | null> => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const leadId = ctx.db.normalizeId("leads", args.leadId);
    if (!leadId) return null;
    const lead = await ctx.db.get("leads", leadId);
    if (!lead || !canAccessLocation(user, lead.locationId)) return null;

    const [canSeeCodeStatus, canSeeFallRisk, canSeeEvacuation] = await Promise.all([
      can(ctx, user, "code_status", "view"),
      can(ctx, user, "assessments", "edit"),
      can(ctx, user, "evacuation", "view"),
    ]);

    const [room, assessments, profile, lastDrill] = await Promise.all([
      ctx.db.query("rooms").withIndex("by_current_lead", (q) => q.eq("currentLeadId", leadId)).first(),
      canSeeFallRisk
        ? ctx.db.query("assessments").withIndex("by_lead", (q) => q.eq("leadId", leadId)).order("desc").take(RECENT_ASSESSMENTS)
        : Promise.resolve([]),
      canSeeEvacuation
        ? ctx.db.query("evacuation_profiles").withIndex("by_lead", (q) => q.eq("leadId", leadId)).first()
        : Promise.resolve(null),
      canSeeEvacuation && lead.locationId
        ? ctx.db.query("fire_drills").withIndex("by_location_and_date", (q) => q.eq("locationId", lead.locationId)).order("desc").first()
        : Promise.resolve(null),
    ]);

    // Same fallback as the evacuation roster: the last drill, until someone sets it properly
    const drill = lastDrill?.evacuations?.find((e) => e.leadId === leadId);
    const assistance: Assistance | null = profile?.assistance ?? (drill ? DRILL_TO_ASSISTANCE[drill.ability] : null);

    const summary = buildSafetySummary({
      // Maintenance staff only see operational fields on the resident record (see leads.get)
      canSeeCareInfo: user.role !== "maintenance",
      canSeeCodeStatus,
      canSeeFallRisk,
      canSeeEvacuation,
      advanceDirective: lead.advanceDirective,
      allergies: lead.allergies,
      diet: lead.dietaryRestrictions,
      mobilityAids: lead.mobilityAids,
      fallRisk: latestFallRisk(assessments),
      evacuation: assistance
        ? { assistance, needs: profile?.needs ?? [], source: profile ? "profile" : "drill" }
        : null,
    });
    // The room board is the source of truth for where someone lives; the profile field is the fallback
    return { summary, room: room?.roomNumber ?? lead.unitNumber ?? null };
  },
});
