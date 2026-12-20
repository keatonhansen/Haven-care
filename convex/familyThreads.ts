import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";

export function getFamilyThread(ctx: QueryCtx, leadId: Id<"leads">) {
  return ctx.db.query("family_threads").withIndex("by_lead", (q) => q.eq("leadId", leadId)).first();
}

/** Updates the conversation summary after a new family or staff message. */
export async function recordFamilyMessage(ctx: MutationCtx, msg: Doc<"family_messages">) {
  const fromFamily = msg.senderType === "family";
  const t = msg._creationTime;
  const thread = await getFamilyThread(ctx, msg.leadId);
  if (!thread) {
    await ctx.db.insert("family_threads", {
      leadId: msg.leadId,
      lastMessageAt: t,
      lastBody: msg.body.slice(0, 120),
      lastFamilyMessageAt: fromFamily ? t : 0,
      firstUnreadFamilyAt: fromFamily ? t : 0,
    });
    return;
  }
  await ctx.db.patch(thread._id, {
    lastMessageAt: t,
    lastBody: msg.body.slice(0, 120),
    ...(fromFamily ? { lastFamilyMessageAt: t, firstUnreadFamilyAt: thread.firstUnreadFamilyAt || t } : {}),
  });
}

/** A staff member read or replied, so nothing in this conversation is waiting on staff. */
export async function clearFamilyUnread(ctx: MutationCtx, leadId: Id<"leads">) {
  const thread = await getFamilyThread(ctx, leadId);
  if (thread && thread.firstUnreadFamilyAt !== 0) await ctx.db.patch(thread._id, { firstUnreadFamilyAt: 0 });
}

/** Recomputes the preview after a message is removed (only the newest few messages are read). */
export async function refreshFamilyThread(ctx: MutationCtx, leadId: Id<"leads">) {
  const thread = await getFamilyThread(ctx, leadId);
  if (!thread) return;
  const recent = await ctx.db.query("family_messages").withIndex("by_lead", (q) => q.eq("leadId", leadId)).order("desc").take(50);
  const visible = recent.filter((m) => !m.deletedAt);
  const latest = visible[0];
  if (!latest) {
    await ctx.db.delete(thread._id);
    return;
  }
  const latestFamily = visible.find((m) => m.senderType === "family");
  await ctx.db.patch(thread._id, {
    lastMessageAt: latest._creationTime,
    lastBody: latest.body.slice(0, 120),
    lastFamilyMessageAt: latestFamily?._creationTime ?? 0,
  });
}
