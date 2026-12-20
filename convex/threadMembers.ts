import type { MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";

/** Adds membership rows for anyone in the thread who doesn't have one yet. */
export async function ensureMembers(ctx: MutationCtx, threadId: Id<"message_threads">, userIds: Id<"users">[], lastMessageAt = "") {
  for (const userId of new Set(userIds)) {
    const existing = await ctx.db
      .query("thread_members")
      .withIndex("by_thread_and_user", (q) => q.eq("threadId", threadId).eq("userId", userId))
      .first();
    if (!existing) await ctx.db.insert("thread_members", { threadId, userId, lastMessageAt, unreadCount: 0 });
  }
}

/** Bumps every member's sort time and adds one unread for everyone except the sender. */
export async function recordThreadMessage(ctx: MutationCtx, thread: Doc<"message_threads">, senderId: Id<"users">, at: string) {
  await ensureMembers(ctx, thread._id, thread.participantIds, at);
  const members = await ctx.db
    .query("thread_members")
    .withIndex("by_thread_and_user", (q) => q.eq("threadId", thread._id))
    .take(500);
  for (const m of members) {
    await ctx.db.patch(m._id, {
      lastMessageAt: at,
      unreadCount: m.userId === senderId ? 0 : m.unreadCount + 1,
    });
  }
}

/** Clears one person's unread count for a thread. */
export async function clearThreadUnread(ctx: MutationCtx, threadId: Id<"message_threads">, userId: Id<"users">) {
  const m = await ctx.db
    .query("thread_members")
    .withIndex("by_thread_and_user", (q) => q.eq("threadId", threadId).eq("userId", userId))
    .first();
  if (m && m.unreadCount !== 0) await ctx.db.patch(m._id, { unreadCount: 0 });
}
