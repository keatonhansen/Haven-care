import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { isGrantActive } from "./securityLogic.ts";

/** An unexpired break-glass grant for this person on this resident, if any. */
export async function activeBreakGlass(ctx: QueryCtx | MutationCtx, userId: Id<"users">, leadId: Id<"leads">) {
  const now = new Date().toISOString();
  const grants = await ctx.db
    .query("break_glass_grants")
    .withIndex("by_user_and_lead", (q) => q.eq("userId", userId).eq("leadId", leadId))
    .order("desc")
    .take(5);
  return grants.find((g) => isGrantActive(g.expiresAt, now)) ?? null;
}

/** Normal access: corporate everywhere, everyone else only their own community. */
export function normallyCanOpen(user: Doc<"users">, lead: Doc<"leads">): boolean {
  if (user.role === "corporate") return true;
  return !!user.locationId && lead.locationId === user.locationId;
}

/** Maintenance only ever sees the operational fields of a record, unless they used break-glass. */
export const seesFullRecord = (user: Doc<"users">) => user.role !== "maintenance";

/** Whether this person can open the full resident record now, counting emergency access. */
export async function canOpenFullRecord(ctx: QueryCtx | MutationCtx, user: Doc<"users">, lead: Doc<"leads">): Promise<boolean> {
  if (normallyCanOpen(user, lead) && seesFullRecord(user)) return true;
  return !!(await activeBreakGlass(ctx, user._id, lead._id));
}
