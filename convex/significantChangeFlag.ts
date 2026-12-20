import type { MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { logAction } from "./auditLog.ts";
import { addDaysToDate, isValidDate } from "./clinicalReviewLogic.ts";
import { CHANGE_FOLLOW_UP_DAYS, pullReviewForward } from "./servicePlans.ts";

export type ChangeSource = "incident" | "vitals" | "care_chart";

const SOURCE_LABELS: Record<ChangeSource, string> = { incident: "incident report", vitals: "vitals", care_chart: "care charting" };
const MAX_TEXT = 2000;

/**
 * A "significant change" toggle on an incident, vitals reading or care chart: logs the change
 * (starting the 24-hr family notice timer), pulls the reassessment and plan review forward,
 * and opens a reassessment task. Returns the new change-log id.
 */
export async function flagSignificantChange(ctx: MutationCtx, user: Doc<"users">, lead: Doc<"leads">, input: {
  observedAt: string;
  observedDate: string;
  change: string;
  intervention?: string;
  source: ChangeSource;
  sourceId: string;
}): Promise<Id<"significant_changes">> {
  const observedDate = isValidDate(input.observedDate) ? input.observedDate : input.observedAt.slice(0, 10);
  const name = `${lead.firstName} ${lead.lastName}`.trim();
  const followUpDue = addDaysToDate(observedDate, CHANGE_FOLLOW_UP_DAYS);
  const change = (input.change.trim() || `Significant change noted in ${SOURCE_LABELS[input.source]}`).slice(0, MAX_TEXT);

  const taskId = await ctx.db.insert("tasks", {
    title: `Reassess ${name} after a significant change`,
    description: `${change}\n\nFlagged from ${SOURCE_LABELS[input.source]}. Complete an RN reassessment and update the service plan.`.slice(0, MAX_TEXT),
    status: "todo",
    priority: "urgent",
    dueDate: followUpDue,
    leadId: lead._id,
    createdBy: user._id,
  });
  const id = await ctx.db.insert("significant_changes", {
    leadId: lead._id, locationId: lead.locationId,
    observedAt: new Date(input.observedAt).toISOString(), observedDate,
    change,
    intervention: (input.intervention?.trim() || "See linked record; RN reassessment requested").slice(0, MAX_TEXT),
    staffName: user.name ?? "Staff", staffPosition: user.title ?? user.role ?? "Staff",
    reportedBy: user._id, source: input.source, sourceId: input.sourceId, taskId,
  });
  await pullReviewForward(ctx, lead, "reassessment", followUpDue, user._id);
  await pullReviewForward(ctx, lead, "service_plan", followUpDue, user._id);
  await logAction(ctx, {
    action: "significant_change.logged", resourceType: "significant_change", resourceId: id,
    resourceLabel: `Significant change · ${name}`,
    after: { change, source: input.source, followUpDue },
    description: `Significant change flagged from ${SOURCE_LABELS[input.source]} for ${name}; family notice due in 24 hours`,
    leadId: lead._id,
  });
  return id;
}
