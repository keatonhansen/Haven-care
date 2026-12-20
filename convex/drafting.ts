import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { chargeClaudeUse } from "./assistantData.ts";
import { can } from "./permissionGuard.ts";
import { canAccessLocation } from "./locationScope.ts";
import { fail } from "./maintenanceAccess.ts";
import { logAction } from "./auditLog.ts";

const kindValidator = v.union(v.literal("handoff"), v.literal("incident"), v.literal("care_note"), v.literal("clinical_summary"));

// Each kind of draft needs the same access as writing that record by hand.
const AREA = { handoff: "shift_handoff", incident: "incidents", care_note: "ai_assistant", clinical_summary: "clinical_notes" } as const;

/**
 * Called once before each Claude draft: checks the Claude permission, the area permission,
 * the community (and resident, if any), counts one use, and records it in the Audit Log.
 */
export const begin = internalMutation({
  args: { kind: kindValidator, locationId: v.optional(v.id("locations")), leadId: v.optional(v.id("leads")) },
  handler: async (ctx, args) => {
    let requested = args.locationId;
    let residentName: string | undefined;
    if (args.leadId) {
      const lead = await ctx.db.get("leads", args.leadId);
      if (!lead) return fail("NOT_FOUND", "Resident not found");
      requested = lead.locationId;
      residentName = `${lead.firstName} ${lead.lastName}`.trim();
    }
    const { user, locationId } = await chargeClaudeUse(ctx, requested);
    if (args.leadId && !canAccessLocation(user, locationId)) return fail("FORBIDDEN", "You don't have access to that resident");
    if (!(await can(ctx, user, AREA[args.kind], "edit"))) return fail("FORBIDDEN", "You don't have access to write this record");

    if (args.kind === "handoff" || args.kind === "clinical_summary") {
      await logAction(ctx, {
        action: "view",
        resourceType: "ai_assistant",
        resourceId: args.leadId ?? locationId,
        resourceLabel: residentName ?? "Shift handoff",
        leadId: args.leadId,
        description: args.kind === "handoff" ? "Claude drafted shift handoff notes from the shift report" : `Claude drafted a clinical note for ${residentName}`,
      });
    }
    return { locationId };
  },
});
