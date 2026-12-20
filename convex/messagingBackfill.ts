import { v } from "convex/values";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel.d.ts";
import { ensureMembers } from "./threadMembers.ts";

const BATCH = 50;

/**
 * One-time catch-up: builds the per-person conversation rows and family conversation
 * summaries from existing messages. Safe to run again; it rebuilds the same values.
 */
export const backfillStaffThreads = internalMutation({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, args): Promise<{ done: boolean; processed: number }> => {
    const page = await ctx.db.query("message_threads").paginate({ numItems: BATCH, cursor: args.cursor });
    for (const thread of page.page) {
      const last = thread.lastMessageAt ?? "";
      await ensureMembers(ctx, thread._id, thread.participantIds, last);
      const recent = await ctx.db
        .query("messages")
        .withIndex("by_thread", (q) => q.eq("threadId", thread._id))
        .order("desc")
        .take(200);
      const members = await ctx.db
        .query("thread_members")
        .withIndex("by_thread_and_user", (q) => q.eq("threadId", thread._id))
        .take(500);
      for (const m of members) {
        const unreadCount = recent.filter((msg) => msg.senderId !== m.userId && !msg.readBy.includes(m.userId)).length;
        await ctx.db.patch(m._id, { lastMessageAt: last, unreadCount });
      }
    }
    if (!page.isDone) await ctx.scheduler.runAfter(0, internal.messagingBackfill.backfillStaffThreads, { cursor: page.continueCursor });
    else await ctx.scheduler.runAfter(0, internal.messagingBackfill.backfillFamilyThreads, { cursor: null });
    return { done: page.isDone, processed: page.page.length };
  },
});

export const backfillFamilyThreads = internalMutation({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, args): Promise<{ done: boolean; processed: number }> => {
    // Walk residents so each conversation is summarized from its own indexed messages
    const page = await ctx.db.query("leads").paginate({ numItems: BATCH, cursor: args.cursor });
    for (const lead of page.page) await summarizeFamilyThread(ctx, lead._id);
    if (!page.isDone) await ctx.scheduler.runAfter(0, internal.messagingBackfill.backfillFamilyThreads, { cursor: page.continueCursor });
    return { done: page.isDone, processed: page.page.length };
  },
});

async function summarizeFamilyThread(ctx: MutationCtx, leadId: Id<"leads">) {
  const recent = (await ctx.db.query("family_messages").withIndex("by_lead", (q) => q.eq("leadId", leadId)).order("desc").take(200))
    .filter((m) => !m.deletedAt);
  const existing = await ctx.db.query("family_threads").withIndex("by_lead", (q) => q.eq("leadId", leadId)).first();
  const latest = recent[0];
  if (!latest) {
    if (existing) await ctx.db.delete(existing._id);
    return;
  }
  const reads = await ctx.db.query("family_message_reads").withIndex("by_lead_and_reader", (q) => q.eq("leadId", leadId)).take(200);
  const staffReadMs = Math.max(0, ...reads.filter((r) => r.readerType === "staff").map((r) => new Date(r.lastReadAt).getTime()));
  const family = recent.filter((m) => m.senderType === "family");
  const unread = family.filter((m) => m._creationTime > staffReadMs);
  const summary = {
    leadId,
    lastMessageAt: latest._creationTime,
    lastBody: latest.body.slice(0, 120),
    lastFamilyMessageAt: family[0]?._creationTime ?? 0,
    firstUnreadFamilyAt: unread.length ? unread[unread.length - 1]._creationTime : 0,
  };
  if (existing) await ctx.db.patch(existing._id, summary);
  else await ctx.db.insert("family_threads", summary);
}
