import { stableToken } from "./authIdentity";
import { opsMutation as mutation, opsQuery as query } from "./residentServer";
import { v } from "convex/values";
import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";

async function getUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return ctx.db
    .query("users")
    .withIndex("by_token", (q) =>
      q.eq("tokenIdentifier", stableToken(identity)),
    )
    .unique();
}

const statusValidator = v.union(
  v.literal("todo"),
  v.literal("in_progress"),
  v.literal("done"),
  v.literal("cancelled"),
);

const priorityValidator = v.union(
  v.literal("low"),
  v.literal("normal"),
  v.literal("urgent"),
);

// Compute the next due date for a recurring task
function nextDueDate(dueDate: string, recurrence: "daily" | "weekly" | "monthly"): string {
  const d = new Date(dueDate + "T00:00:00Z");
  if (recurrence === "daily") d.setUTCDate(d.getUTCDate() + 1);
  else if (recurrence === "weekly") d.setUTCDate(d.getUTCDate() + 7);
  else d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString().slice(0, 10);
}

// ─── Queries ──────────────────────────────────────────────────────

export const list = query({
  args: {
    assignedTo: v.optional(v.id("users")),   // filter by assignee
    status: v.optional(statusValidator),      // filter by status
    leadId: v.optional(v.id("leads")),        // filter by resident
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return [];

    let tasks;
    if (args.leadId) {
      tasks = await ctx.db
        .query("tasks")
        .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
        .collect();
    } else if (args.assignedTo) {
      tasks = await ctx.db
        .query("tasks")
        .withIndex("by_assigned", (q) => q.eq("assignedTo", args.assignedTo))
        .collect();
    } else {
      tasks = await ctx.db.query("tasks").collect();
    }

    if (args.status) {
      tasks = tasks.filter((t) => t.status === args.status);
    }

    // Sort: urgent first, then by due date, then by creation
    return tasks.sort((a, b) => {
      const pOrder = { urgent: 0, normal: 1, low: 2 };
      const pDiff = pOrder[a.priority] - pOrder[b.priority];
      if (pDiff !== 0) return pDiff;
      if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      if (a.dueDate) return -1;
      if (b.dueDate) return 1;
      return a._creationTime - b._creationTime;
    });
  },
});

export const getMyTasks = query({
  args: {
    status: v.optional(statusValidator),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return [];
    const tasks = await ctx.db
      .query("tasks")
      .withIndex("by_assigned", (q) => q.eq("assignedTo", user._id))
      .collect();
    const filtered = args.status ? tasks.filter((t) => t.status === args.status) : tasks;
    return filtered.sort((a, b) => {
      const pOrder = { urgent: 0, normal: 1, low: 2 };
      const pDiff = pOrder[a.priority] - pOrder[b.priority];
      if (pDiff !== 0) return pDiff;
      if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      if (a.dueDate) return -1;
      if (b.dueDate) return 1;
      return a._creationTime - b._creationTime;
    });
  },
});

export const getStats = query({
  args: {},
  handler: async (ctx) => {
    const user = await getUser(ctx);
    if (!user) return null;
    const all = await ctx.db.query("tasks").collect();
    const today = new Date().toISOString().slice(0, 10);
    return {
      total: all.length,
      todo: all.filter((t) => t.status === "todo").length,
      in_progress: all.filter((t) => t.status === "in_progress").length,
      done: all.filter((t) => t.status === "done").length,
      overdue: all.filter(
        (t) => t.dueDate && t.dueDate < today && t.status !== "done" && t.status !== "cancelled"
      ).length,
      urgent: all.filter((t) => t.priority === "urgent" && t.status !== "done" && t.status !== "cancelled").length,
    };
  },
});

// ─── Mutations ────────────────────────────────────────────────────

export const create = mutation({
  args: {
    title: v.string(),
    description: v.optional(v.string()),
    priority: priorityValidator,
    dueDate: v.optional(v.string()),
    assignedTo: v.optional(v.id("users")),
    leadId: v.optional(v.id("leads")),
    recurrence: v.optional(v.union(v.literal("daily"), v.literal("weekly"), v.literal("monthly"))),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    return ctx.db.insert("tasks", {
      ...args,
      status: "todo",
      createdBy: user._id,
    });
  },
});

export const update = mutation({
  args: {
    id: v.id("tasks"),
    title: v.optional(v.string()),
    description: v.optional(v.string()),
    status: v.optional(statusValidator),
    priority: v.optional(priorityValidator),
    dueDate: v.optional(v.string()),
    assignedTo: v.optional(v.id("users")),
    leadId: v.optional(v.id("leads")),
    recurrence: v.optional(v.union(v.literal("daily"), v.literal("weekly"), v.literal("monthly"), v.null())),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const { id, ...rest } = args;
    const updates = { ...rest, recurrence: rest.recurrence === null ? undefined : rest.recurrence };
    // If marking done, set completedAt; if un-done, clear it
    if (updates.status === "done") {
      const existing = await ctx.db.get(id);
      await ctx.db.patch(id, { ...updates, completedAt: new Date().toISOString() });
      // If this is a recurring task, schedule the next occurrence
      if (existing?.recurrence && existing.dueDate) {
        const next = nextDueDate(existing.dueDate, existing.recurrence);
        await ctx.db.insert("tasks", {
          title: existing.title,
          description: existing.description,
          status: "todo",
          priority: existing.priority,
          dueDate: next,
          assignedTo: existing.assignedTo,
          leadId: existing.leadId,
          createdBy: existing.createdBy,
          recurrence: existing.recurrence,
        });
      }
    } else {
      await ctx.db.patch(id, { ...updates, completedAt: undefined });
    }
  },
});

// Claim an unassigned task for yourself
export const claim = mutation({
  args: { id: v.id("tasks") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const task = await ctx.db.get(args.id);
    if (!task) throw new ConvexError({ message: "Task not found", code: "NOT_FOUND" });
    if (task.assignedTo) throw new ConvexError({ message: "Task is already assigned", code: "CONFLICT" });
    await ctx.db.patch(args.id, { assignedTo: user._id, status: task.status === "todo" ? "in_progress" : task.status });
  },
});

export const remove = mutation({
  args: { id: v.id("tasks") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    // Clean up comments first (bounded, tasks have few comments)
    const comments = await ctx.db.query("task_comments").withIndex("by_task", (q) => q.eq("taskId", args.id)).collect();
    for (const c of comments) await ctx.db.delete(c._id);
    await ctx.db.delete(args.id);
  },
});

// ─── Comments ─────────────────────────────────────────────────────

export const listComments = query({
  args: { taskId: v.id("tasks") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return [];
    const comments = await ctx.db
      .query("task_comments")
      .withIndex("by_task", (q) => q.eq("taskId", args.taskId))
      .order("asc")
      .collect();
    return Promise.all(
      comments.map(async (c) => {
        const author = await ctx.db.get(c.authorId);
        return { ...c, authorName: author?.name ?? author?.email ?? "Unknown" };
      }),
    );
  },
});

export const addComment = mutation({
  args: { taskId: v.id("tasks"), body: v.string() },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    if (!args.body.trim()) throw new ConvexError({ message: "Comment cannot be empty", code: "BAD_REQUEST" });
    const task = await ctx.db.get(args.taskId);
    if (!task) throw new ConvexError({ message: "Task not found", code: "NOT_FOUND" });
    return ctx.db.insert("task_comments", {
      taskId: args.taskId,
      authorId: user._id,
      body: args.body.trim(),
    });
  },
});
