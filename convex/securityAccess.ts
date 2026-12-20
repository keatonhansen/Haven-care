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

/** Job titles that count as the Executive Director (Haven has no separate role for it). */
export const isExecutiveDirectorTitle = (title: string | undefined) => /\bexecutive\s+director\b/i.test(title ?? "");

/**
 * Who is alerted when someone uses break-glass on a resident: every active staff member at that
 * community titled "Executive Director", plus whoever is acting administrator today. If nobody
 * fits, corporate is alerted instead. The person who broke the glass is never alerted about themselves.
 */
export async function breakGlassRecipients(
  ctx: QueryCtx | MutationCtx,
  lead: Doc<"leads">,
  requesterId: Id<"users">,
  today: string = new Date().toISOString().slice(0, 10),
): Promise<Doc<"users">[]> {
  const out = new Map<Id<"users">, Doc<"users">>();
  if (lead.locationId) {
    const staff = await ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", lead.locationId)).take(500);
    for (const u of staff) if (u.isActive !== false && isExecutiveDirectorTitle(u.title)) out.set(u._id, u);
    const acting = await ctx.db
      .query("acting_administrators")
      .withIndex("by_location_and_end", (q) => q.eq("locationId", lead.locationId!).gte("endDate", today))
      .take(50);
    for (const a of acting) {
      if (a.revokedAt || a.startDate > today || out.has(a.actingUserId)) continue;
      const u = await ctx.db.get("users", a.actingUserId);
      if (u && u.isActive !== false) out.set(u._id, u);
    }
  }
  out.delete(requesterId);
  if (out.size > 0) return [...out.values()];
  const all = await ctx.db.query("users").take(2000);
  return all.filter((u) => u.role === "corporate" && u.isActive !== false && u._id !== requesterId);
}
