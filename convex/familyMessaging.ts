import { stableToken } from "./authIdentity";
import { v, ConvexError } from "convex/values";
import { query, mutation, publicMutation, publicQuery } from "./residentServer";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { familyMessagesSince, staffReadAt, unreadFamilyMessageCount } from "./unreadCounts.ts";
import { clearFamilyUnread, recordFamilyMessage, refreshFamilyThread } from "./familyThreads.ts";

// ─── Auth helpers ────────────────────────────────────────────────────────────

async function requireStaff(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  const user = await ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
    .unique();
  if (!user) throw new ConvexError({ message: "User not found", code: "NOT_FOUND" });
  return user;
}

async function getFamilyAccessForLead(
  ctx: QueryCtx | MutationCtx,
  leadId: Id<"leads">
) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;

  // Try tokenIdentifier first
  const byToken = await ctx.db
    .query("family_access")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
    .filter((q) => q.eq(q.field("leadId"), leadId))
    .first();
  if (byToken) return byToken;

  // Fall back to email
  if (identity.email) {
    const byEmail = await ctx.db
      .query("family_access")
      .withIndex("by_email", (q) => q.eq("inviteEmail", identity.email!))
      .filter((q) => q.eq(q.field("leadId"), leadId))
      .first();
    return byEmail ?? null;
  }
  return null;
}

// ─── Staff queries ────────────────────────────────────────────────────────────

// Conversations shown in the staff list, and newest messages loaded per conversation
const FAMILY_THREAD_LIST_LIMIT = 150;
const FAMILY_MESSAGE_PAGE = 200;

/** The newest visible messages for one resident, oldest first. */
async function recentFamilyMessages(ctx: QueryCtx, leadId: Id<"leads">) {
  const newest = await ctx.db
    .query("family_messages")
    .withIndex("by_lead", (q) => q.eq("leadId", leadId))
    .order("desc")
    .take(FAMILY_MESSAGE_PAGE);
  return newest.filter((m) => !m.deletedAt).reverse();
}

/** Saves a message and updates the conversation summary. */
async function insertFamilyMessage(ctx: MutationCtx, msg: Omit<Doc<"family_messages">, "_id" | "_creationTime">) {
  const id = await ctx.db.insert("family_messages", msg);
  const saved = await ctx.db.get(id);
  if (saved) await recordFamilyMessage(ctx, saved);
}

// One row per resident conversation, newest activity first, with this staff member's unread count
export const staffThreadList = query({
  args: {},
  handler: async (ctx): Promise<{
    leadId: Id<"leads">;
    residentName: string;
    lastMessage: string | null;
    lastMessageAt: number | null;
    unreadCount: number;
  }[]> => {
    const user = await requireStaff(ctx);
    const threads = await ctx.db.query("family_threads").withIndex("by_last").order("desc").take(FAMILY_THREAD_LIST_LIMIT);
    return Promise.all(
      threads.map(async (t) => {
        const [lead, since] = await Promise.all([ctx.db.get(t.leadId), staffReadAt(ctx, t.leadId, user._id)]);
        const unreadCount = t.lastFamilyMessageAt > since ? await familyMessagesSince(ctx, t.leadId, since) : 0;
        return {
          leadId: t.leadId,
          residentName: lead ? `${lead.firstName} ${lead.lastName}` : "Unknown",
          lastMessage: t.lastBody.slice(0, 80),
          lastMessageAt: t.lastMessageAt,
          unreadCount,
        };
      }),
    );
  },
});

// Get messages for a specific resident thread (staff view)
export const staffGetMessages = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    await requireStaff(ctx);
    return recentFamilyMessages(ctx, args.leadId);
  },
});

// ─── Staff mutations ──────────────────────────────────────────────────────────

export const staffSendMessage = mutation({
  args: {
    leadId: v.id("leads"),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireStaff(ctx);
    if (!args.body.trim()) throw new ConvexError({ message: "Message cannot be empty", code: "BAD_REQUEST" });
    await insertFamilyMessage(ctx, {
      leadId: args.leadId,
      senderType: "staff",
      senderName: user.name ?? user.email ?? "Staff",
      senderId: user._id,
      body: args.body.trim(),
    });
    // Update read cursor for this staff member
    await markStaffRead(ctx, args.leadId, user._id);
  },
});

// Staff: broadcast to all active family members of a resident
export const staffBroadcast = mutation({
  args: {
    leadId: v.id("leads"),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireStaff(ctx);
    if (!args.body.trim()) throw new ConvexError({ message: "Message cannot be empty", code: "BAD_REQUEST" });
    // Validate the lead exists
    const lead = await ctx.db.get(args.leadId);
    if (!lead) throw new ConvexError({ message: "Resident not found", code: "NOT_FOUND" });
    // Insert the broadcast message (tagged same as regular staff message but with [Broadcast] prefix)
    await insertFamilyMessage(ctx, {
      leadId: args.leadId,
      senderType: "staff",
      senderName: user.name ?? user.email ?? "Staff",
      senderId: user._id,
      body: `[Broadcast] ${args.body.trim()}`,
    });
    await markStaffRead(ctx, args.leadId, user._id);
  },
});

export const staffMarkRead = mutation({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await requireStaff(ctx);
    await markStaffRead(ctx, args.leadId, user._id);
  },
});

export const staffDeleteMessage = mutation({
  args: { messageId: v.id("family_messages") },
  handler: async (ctx, args) => {
    await requireStaff(ctx);
    const msg = await ctx.db.get(args.messageId);
    if (!msg) throw new ConvexError({ message: "Message not found", code: "NOT_FOUND" });
    await ctx.db.patch(args.messageId, { deletedAt: new Date().toISOString() });
    await refreshFamilyThread(ctx, msg.leadId);
  },
});

// ─── Family queries ───────────────────────────────────────────────────────────

export const familyGetMessages = publicQuery({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const access = await getFamilyAccessForLead(ctx, args.leadId);
    if (!access || !access.active) throw new ConvexError({ message: "Access denied", code: "FORBIDDEN" });
    return recentFamilyMessages(ctx, args.leadId);
  },
});

// ─── Family mutations ─────────────────────────────────────────────────────────

export const familySendMessage = publicMutation({
  args: {
    leadId: v.id("leads"),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    const access = await getFamilyAccessForLead(ctx, args.leadId);
    if (!access || !access.active) throw new ConvexError({ message: "Access denied", code: "FORBIDDEN" });
    if (!args.body.trim()) throw new ConvexError({ message: "Message cannot be empty", code: "BAD_REQUEST" });
    await insertFamilyMessage(ctx, {
      leadId: args.leadId,
      senderType: "family",
      senderName: access.name,
      senderFamilyId: access._id,
      body: args.body.trim(),
    });
    // Update read cursor for this family member
    const now = new Date().toISOString();
    const existing = await ctx.db
      .query("family_message_reads")
      .withIndex("by_lead_and_reader", (q) =>
        q.eq("leadId", args.leadId).eq("readerId", access._id)
      )
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, { lastReadAt: now });
    } else {
      await ctx.db.insert("family_message_reads", {
        leadId: args.leadId,
        readerType: "family",
        readerId: access._id,
        lastReadAt: now,
      });
    }
  },
});

export const familyMarkRead = publicMutation({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const access = await getFamilyAccessForLead(ctx, args.leadId);
    if (!access || !access.active) return;
    const now = new Date().toISOString();
    const existing = await ctx.db
      .query("family_message_reads")
      .withIndex("by_lead_and_reader", (q) =>
        q.eq("leadId", args.leadId).eq("readerId", access._id)
      )
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, { lastReadAt: now });
    } else {
      await ctx.db.insert("family_message_reads", {
        leadId: args.leadId,
        readerType: "family",
        readerId: access._id,
        lastReadAt: now,
      });
    }
  },
});

// ─── Internal helper ──────────────────────────────────────────────────────────

async function markStaffRead(ctx: MutationCtx, leadId: Id<"leads">, userId: Id<"users">) {
  await clearFamilyUnread(ctx, leadId);
  const now = new Date().toISOString();
  const existing = await ctx.db
    .query("family_message_reads")
    .withIndex("by_lead_and_reader", (q) =>
      q.eq("leadId", leadId).eq("readerId", userId)
    )
    .first();
  if (existing) {
    await ctx.db.patch(existing._id, { lastReadAt: now });
  } else {
    await ctx.db.insert("family_message_reads", {
      leadId,
      readerType: "staff",
      readerId: userId,
      lastReadAt: now,
    });
  }
}

// ─── Stats for sidebar badge ──────────────────────────────────────────────────

export const staffUnreadCount = query({
  args: {},
  handler: async (ctx): Promise<number> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return 0;
    const user = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
      .unique();
    if (!user) return 0;

    return unreadFamilyMessageCount(ctx, user._id);
  },
});
