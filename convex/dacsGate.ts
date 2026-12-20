// DACS clearance gate (UCA 26B-2-120): nobody works a solo shift or takes resident work alone
// until DACS is Cleared. An administrator may record a Supervised Onboarding Override.
import { ConvexError } from "convex/values";
import type { MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel.d.ts";
import { logAction } from "./auditLog.ts";
import { isCorporate } from "./locationScope.ts";
import { dacsOf, loadStaffRecords } from "./staffReadinessData.ts";
import { DACS_LABELS, canWorkSolo, dacsBlockMessage, overrideProblem } from "./staffReadinessLogic.ts";

export type SupervisedOverride = { reason: string; byId: Doc<"users">["_id"]; byName: string; at: string };

const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};

export const canOverride = (u: Doc<"users">) => u.role === "admin" || isCorporate(u);

/**
 * Returns undefined when the employee is cleared, the recorded override when an admin gave one,
 * and throws otherwise. Every override writes a high-priority audit entry.
 */
export async function enforceDacsGate(ctx: MutationCtx, p: {
  caller: Doc<"users">;
  staff: Doc<"users">;
  onDate: string;
  overrideReason?: string;
  /** e.g. "shift on 2026-12-20 07:00–15:00" */
  context: string;
  resourceType: string;
  resourceId?: string;
}): Promise<SupervisedOverride | undefined> {
  const dacs = dacsOf(await loadStaffRecords(ctx, p.staff), p.onDate);
  if (canWorkSolo(dacs)) return undefined;
  const name = p.staff.name ?? p.staff.email ?? "This employee";
  if (p.overrideReason === undefined) return fail("FORBIDDEN", dacsBlockMessage(name, dacs));
  if (!canOverride(p.caller)) return fail("FORBIDDEN", "Only an administrator can approve a Supervised Onboarding Override");
  if (dacs.status === "denied") return fail("FORBIDDEN", `${name}'s DACS clearance was denied. They can't be assigned resident work, even supervised.`);
  const problem = overrideProblem(p.overrideReason);
  if (problem) return fail("BAD_REQUEST", problem);

  const reason = p.overrideReason.trim();
  const override = { reason, byId: p.caller._id, byName: p.caller.name ?? "Administrator", at: new Date().toISOString() };
  await logAction(ctx, {
    action: "dacs.supervised_override", resourceType: p.resourceType, resourceId: p.resourceId, resourceLabel: name, priority: "high",
    description: `${override.byName} approved a Supervised Onboarding Override for ${name} (${DACS_LABELS[dacs.status]}): ${p.context}. Reason: ${reason}`,
    after: { staffId: p.staff._id, dacsStatus: dacs.status, reason, context: p.context },
  });
  return override;
}
