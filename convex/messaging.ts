import { stableToken } from "./authIdentity";
import { opsQuery as query, opsMutation as mutation } from "./residentServer";
import { v, ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { unreadStaffMessageCount } from "./unreadCounts.ts";
import { clearThreadUnread, ensureMembers, recordThreadMessage } from "./threadMembers.ts";

// PHI-restricted roles — cannot see resident-linked thread details
const PHI_RESTRICTED = new Set(["maintenance", "housekeeper", "driver", "dining"]);

async function requireUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  const user = await ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
    .unique();
  if (!user) throw new ConvexError({ message: "User not found", code: "NOT_FOUND" });
  return user;
}

// Most recent conversations shown in the list; older ones stay reachable once they get a new message
const THREAD_LIST_LIMIT = 100;
// Newest messages loaded when a conversation is opened
const MESSAGE_PAGE = 200;

// List the threads the current user participates in, newest activity first
export const listMyThreads = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const memberships = await ctx.db
      .query("thread_members")
      .withIndex("by_user_and_last", (q) => q.eq("userId", user._id))
      .order("desc")
      .take(THREAD_LIST_LIMIT);
    const threads = await Promise.all(memberships.map((m) => ctx.db.get(m.threadId)));
    // Several threads share the same people, so each person is read once
    const people = new Map<Id<"users">, Promise<Doc<"users"> | null>>();
    const person = (id: Id<"users">) => {
      if (!people.has(id)) people.set(id, ctx.db.get(id));
      return people.get(id)!;
    };
    const rows = await Promise.all(
      memberships.map(async (m, i) => {
        const thread = threads[i];
        if (!thread) return null;
        const [participants, lead] = await Promise.all([
          Promise.all(thread.participantIds.map(person)),
          thread.leadId ? ctx.db.get(thread.leadId) : null,
        ]);
        return {
          ...thread,
          participants: participants.flatMap((p) => (p ? [{ _id: p._id, name: p.name, role: p.role }] : [])),
          leadName: lead ? `${lead.firstName} ${lead.lastName}` : null,
          unreadCount: m.unreadCount,
        };
      }),
    );
    return rows.filter((r) => r !== null);
  },
});

// Count total unread messages across all threads for notification badge
export const unreadCount = query({
  args: {},
  handler: async (ctx): Promise<number> => {
    const user = await requireUser(ctx);
    return unreadStaffMessageCount(ctx, user._id);
  },
});

// Get messages in a thread
export const getMessages = query({
  args: { threadId: v.id("message_threads") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const thread = await ctx.db.get(args.threadId);
    if (!thread) throw new ConvexError({ message: "Thread not found", code: "NOT_FOUND" });
    if (!thread.participantIds.includes(user._id)) {
      throw new ConvexError({ message: "Not a participant", code: "FORBIDDEN" });
    }
    // Only the newest messages; very long conversations start at a recent point
    const newest = await ctx.db
      .query("messages")
      .withIndex("by_thread", (q) => q.eq("threadId", args.threadId))
      .order("desc")
      .take(MESSAGE_PAGE);
    const senders = new Map<Id<"users">, Promise<Doc<"users"> | null>>();
    for (const m of newest) if (!senders.has(m.senderId)) senders.set(m.senderId, ctx.db.get(m.senderId));
    return Promise.all(
      newest.reverse().map(async (m) => {
        const sender = await senders.get(m.senderId)!;
        return {
          _id: m._id,
          _creationTime: m._creationTime,
          threadId: m.threadId,
          senderId: m.senderId,
          body: m.body,
          senderName: sender?.name ?? "Unknown",
          senderRole: sender?.role ?? null,
          isOwn: m.senderId === user._id,
        };
      }),
    );
  },
});

// Get or create a DM thread between current user and another user
export const getOrCreateDm = mutation({
  args: { otherUserId: v.id("users") },
  handler: async (ctx, args): Promise<Id<"message_threads">> => {
    const user = await requireUser(ctx);
    if (user._id === args.otherUserId) {
      throw new ConvexError({ message: "Cannot DM yourself", code: "BAD_REQUEST" });
    }
    // Canonical key: sorted IDs joined
    const dmKey = [user._id, args.otherUserId].sort().join("|");
    const existing = await ctx.db
      .query("message_threads")
      .withIndex("by_dm_key", (q) => q.eq("dmKey", dmKey))
      .first();
    if (existing) return existing._id;
    const threadId = await ctx.db.insert("message_threads", {
      type: "direct",
      dmKey,
      participantIds: [user._id, args.otherUserId],
      createdBy: user._id,
    });
    await ensureMembers(ctx, threadId, [user._id, args.otherUserId]);
    return threadId;
  },
});

// Create a resident-linked thread
export const createResidentThread = mutation({
  args: {
    leadId: v.id("leads"),
    subject: v.string(),
    participantIds: v.array(v.id("users")),
  },
  handler: async (ctx, args): Promise<Id<"message_threads">> => {
    const user = await requireUser(ctx);
    const allParticipants = Array.from(new Set([user._id, ...args.participantIds]));
    const threadId = await ctx.db.insert("message_threads", {
      type: "resident",
      leadId: args.leadId,
      subject: args.subject,
      participantIds: allParticipants,
      createdBy: user._id,
    });
    await ensureMembers(ctx, threadId, allParticipants);
    return threadId;
  },
});

// Create a staff group channel (e.g. department-wide discussion)
export const createGroupThread = mutation({
  args: {
    subject: v.string(),
    participantIds: v.array(v.id("users")),
  },
  handler: async (ctx, args): Promise<Id<"message_threads">> => {
    const user = await requireUser(ctx);
    if (args.participantIds.length < 1) {
      throw new ConvexError({ message: "Add at least one other participant", code: "BAD_REQUEST" });
    }
    const allParticipants = Array.from(new Set([user._id, ...args.participantIds]));
    const threadId = await ctx.db.insert("message_threads", {
      type: "group",
      subject: args.subject,
      participantIds: allParticipants,
      createdBy: user._id,
    });
    await ensureMembers(ctx, threadId, allParticipants);
    return threadId;
  },
});

// Send a message
export const sendMessage = mutation({
  args: {
    threadId: v.id("message_threads"),
    body: v.string(),
  },
  handler: async (ctx, args): Promise<void> => {
    const user = await requireUser(ctx);
    const thread = await ctx.db.get(args.threadId);
    if (!thread) throw new ConvexError({ message: "Thread not found", code: "NOT_FOUND" });
    if (!thread.participantIds.includes(user._id)) {
      throw new ConvexError({ message: "Not a participant", code: "FORBIDDEN" });
    }
    const now = new Date().toISOString();
    await ctx.db.insert("messages", {
      threadId: args.threadId,
      senderId: user._id,
      body: args.body.trim(),
      readBy: [user._id],
    });
    // Update thread metadata
    await ctx.db.patch(args.threadId, {
      lastMessageAt: now,
      lastMessagePreview: args.body.trim().slice(0, 80),
    });
    await recordThreadMessage(ctx, thread, user._id, now);
  },
});

// Mark the thread read for the current user (one small write, however long the conversation)
export const markThreadRead = mutation({
  args: { threadId: v.id("message_threads") },
  handler: async (ctx, args): Promise<void> => {
    const user = await requireUser(ctx);
    await clearThreadUnread(ctx, args.threadId, user._id);
  },
});

// List all users (for starting new conversations)
export const listUsers = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const all = await ctx.db.query("users").collect();
    return all
      .filter((u) => u._id !== user._id)
      .map((u) => ({ _id: u._id, name: u.name, email: u.email, role: u.role }));
  },
});
