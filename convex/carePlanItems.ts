import { mutation, query } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, canAccessLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import {
  MAX_TASKS_PER_RESIDENT, assertRoomForTask, getResident, getTask, requireRole,
} from "./careCharting.ts";
import { can } from "./permissionGuard.ts";

/** Charting counts stop here; the UI shows "500+" */
export const MAX_COUNTED_CHARTS = 500;
const MAX_RESOLVED_SHOWN = 30;

export type ResolvedItem = Doc<"care_tasks"> & {
  resolvedByName: string | null;
  timesCharted: number;
};

export type ResidentCarePlan = { active: Doc<"care_tasks">[]; resolved: ResolvedItem[] };

/** A resident's shift care plan: active items plus recently resolved ones with their charting history. */
export const forResident = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args): Promise<ResidentCarePlan | null> => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "care_charting", "edit"))) return null;
    const lead = await ctx.db.get(args.leadId);
    if (!lead || !canAccessLocation(user, lead.locationId)) return null;

    const [active, resolved] = await Promise.all([
      ctx.db.query("care_tasks").withIndex("by_lead_and_isActive", (q) => q.eq("leadId", lead._id).eq("isActive", true)).take(MAX_TASKS_PER_RESIDENT),
      ctx.db.query("care_tasks").withIndex("by_lead_and_isActive", (q) => q.eq("leadId", lead._id).eq("isActive", false)).order("desc").take(MAX_RESOLVED_SHOWN),
    ]);
    const counts = await Promise.all(
      resolved.map((t) =>
        ctx.db.query("care_charts").withIndex("by_task_and_date_and_shift", (q) => q.eq("taskId", t._id)).take(MAX_COUNTED_CHARTS),
      ),
    );
    const staffIds = [...new Set(resolved.flatMap((t) => (t.resolvedBy ? [t.resolvedBy] : [])))];
    const staff = await Promise.all(staffIds.map((id) => ctx.db.get(id)));
    const names = new Map(staff.flatMap((s) => (s ? [[s._id, s.name ?? s.email ?? "Staff"] as const] : [])));

    return {
      active,
      resolved: resolved
        .map((t, i) => ({ ...t, resolvedByName: t.resolvedBy ? names.get(t.resolvedBy) ?? "Staff" : null, timesCharted: counts[i].length }))
        .sort((a, b) => (b.deactivatedAt ?? "").localeCompare(a.deactivatedAt ?? "")),
    };
  },
});

/**
 * Puts a resolved item back on the plan as a fresh copy. The old row keeps its resolved
 * date so shifts in between aren't reported as missed care.
 */
export const reopen = mutation({
  args: { id: v.id("care_tasks") },
  handler: async (ctx, args): Promise<Id<"care_tasks">> => {
    const user = await requireRole(ctx, "manage", "change care tasks");
    const old = await getTask(ctx, user, args.id);
    if (old.isActive) throw new ConvexError({ message: "This item is already active", code: "BAD_REQUEST" });
    const lead = await getResident(ctx, user, old.leadId);
    await assertRoomForTask(ctx, lead._id);
    const id = await ctx.db.insert("care_tasks", {
      leadId: lead._id, locationId: lead.locationId, type: old.type, label: old.label, shifts: old.shifts,
      assistLevel: old.assistLevel, instructions: old.instructions, goal: old.goal, frequency: old.frequency,
      isActive: true, createdBy: user._id,
    });
    await logAction(ctx, {
      action: "care_task.reopen", resourceType: "care_task", resourceId: id, resourceLabel: old.label,
      description: `Reopened care plan item "${old.label}" for ${lead.firstName} ${lead.lastName}`, leadId: lead._id,
    });
    return id;
  },
});
