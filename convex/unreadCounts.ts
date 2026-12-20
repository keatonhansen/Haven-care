import type { QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel.d.ts";

// Badge reads are capped so they stay quick however much history builds up
const UNREAD_THREAD_CAP = 200;
const FAMILY_THREAD_CAP = 200;
const PER_THREAD_UNREAD_CAP = 99;

/** Unread staff-to-staff messages for a user across every thread they belong to. */
export async function unreadStaffMessageCount(ctx: QueryCtx, userId: Id<"users">): Promise<number> {
  const unread = await ctx.db
    .query("thread_members")
    .withIndex("by_user_and_unread", (q) => q.eq("userId", userId).gt("unreadCount", 0))
    .take(UNREAD_THREAD_CAP);
  return unread.reduce((sum, m) => sum + m.unreadCount, 0);
}

/** How many family messages in one resident's conversation arrived after `sinceMs`. */
export async function familyMessagesSince(ctx: QueryCtx, leadId: Id<"leads">, sinceMs: number): Promise<number> {
  const newer = await ctx.db
    .query("family_messages")
    .withIndex("by_lead", (q) => q.eq("leadId", leadId).gt("_creationTime", sinceMs))
    .take(PER_THREAD_UNREAD_CAP + 20);
  return Math.min(PER_THREAD_UNREAD_CAP, newer.filter((m) => m.senderType === "family" && !m.deletedAt).length);
}

/** A staff member's read time for one resident's family conversation (0 = never read). */
export async function staffReadAt(ctx: QueryCtx, leadId: Id<"leads">, userId: Id<"users">): Promise<number> {
  const read = await ctx.db
    .query("family_message_reads")
    .withIndex("by_lead_and_reader", (q) => q.eq("leadId", leadId).eq("readerId", userId))
    .first();
  return read ? new Date(read.lastReadAt).getTime() : 0;
}

/** Family messages a staff member hasn't read yet. Pass `includeLead` to limit to residents they can see. */
export async function unreadFamilyMessageCount(
  ctx: QueryCtx,
  userId: Id<"users">,
  includeLead: (leadId: Id<"leads">) => boolean = () => true,
): Promise<number> {
  // Conversations where a family wrote most recently come first
  const threads = await ctx.db
    .query("family_threads")
    .withIndex("by_last_family", (q) => q.gt("lastFamilyMessageAt", 0))
    .order("desc")
    .take(FAMILY_THREAD_CAP);
  const counts = await Promise.all(
    threads.filter((t) => includeLead(t.leadId)).map(async (t) => {
      const since = await staffReadAt(ctx, t.leadId, userId);
      // Nothing new from the family since this person last looked
      if (t.lastFamilyMessageAt <= since) return 0;
      return familyMessagesSince(ctx, t.leadId, since);
    }),
  );
  return counts.reduce((sum, n) => sum + n, 0);
}

/** Residents (up to the cap) whose family has waited since before `cutoffMs` for staff to read. */
export function staleFamilyThreads(ctx: QueryCtx, cutoffMs: number) {
  return ctx.db
    .query("family_threads")
    .withIndex("by_first_unread", (q) => q.gt("firstUnreadFamilyAt", 0).lt("firstUnreadFamilyAt", cutoffMs))
    .take(FAMILY_THREAD_CAP);
}

/** How many residents' families are waiting on a staff reply since before `cutoffMs`. */
export async function staleFamilyThreadCount(ctx: QueryCtx, cutoffMs: number): Promise<number> {
  return (await staleFamilyThreads(ctx, cutoffMs)).length;
}
