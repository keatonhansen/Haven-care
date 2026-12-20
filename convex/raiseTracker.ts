import { stableToken } from "./authIdentity";
import { query, mutation, type QueryCtx, type MutationCtx } from "./_generated/server";
import { v } from "convex/values";
import { ConvexError } from "convex/values";
import type { Id, Doc } from "./_generated/dataModel.d.ts";
import { isFeatureOn, requireFeature } from "./featureGuard.ts";

// ── Requirements config ───────────────────────────────────────────────────────

export const REQUIREMENTS = [
  { id: "food_handler",   label: "Food Handler's Card",            category: "credentials", required: true,  points: 50 },
  { id: "fingerprint",    label: "Fingerprint Clearance",          category: "credentials", required: true,  points: 50 },
  { id: "role_cert",      label: "Role-Specific Certifications",   category: "credentials", required: true,  points: 40 },
  { id: "onboarding",     label: "Onboarding & Orientation",       category: "training",    required: true,  points: 30 },
  { id: "compliance",     label: "Annual Compliance Training",     category: "training",    required: true,  points: 40 },
  { id: "role_training",  label: "Role-Specific Training",         category: "training",    required: true,  points: 35 },
  { id: "extra_training", label: "Additional / Voluntary Training",category: "training",    required: false, points: 20 },
  { id: "attendance",     label: "Attendance & Punctuality",       category: "core_comp",   required: true,  points: 45 },
  { id: "performance",    label: "Performance Review (Meets+)",    category: "core_comp",   required: true,  points: 60 },
  { id: "conduct",        label: "No Active Disciplinary Actions", category: "core_comp",   required: true,  points: 45 },
  { id: "tenure",         label: "Tenure Minimum Met",             category: "core_comp",   required: true,  points: 30 },
  { id: "teamwork",       label: "Teamwork & Communication",       category: "core_comp",   required: false, points: 25 },
] as const;

// ── Auth helpers ──────────────────────────────────────────────────────────────

async function getCallerUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return ctx.db.query("users").withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity))).unique();
}

async function requireCaller(ctx: MutationCtx) {
  const user = await getCallerUser(ctx);
  if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  return user;
}

async function requireAdmin(ctx: MutationCtx) {
  const user = await requireCaller(ctx);
  if (user.role !== "admin") throw new ConvexError({ message: "Admin only", code: "FORBIDDEN" });
  await requireFeature(ctx, user.locationId, "raise_tracker");
  return user;
}

/** Signed-in caller if the tracker is on for their community, else null (queries return empty instead of throwing). */
async function getUserIfOn(ctx: QueryCtx): Promise<Doc<"users"> | null> {
  const user = await getCallerUser(ctx);
  if (!user) return null;
  return (await isFeatureOn(ctx, user.locationId, "raise_tracker")) ? user : null;
}

// ── Queries ───────────────────────────────────────────────────────────────────

export const listEmployees = query({
  args: {},
  handler: async (ctx) => {
    const user = await getUserIfOn(ctx);
    if (!user) return [];
    return ctx.db.query("raise_employees").collect();
  },
});

export const getEmployee = query({
  args: { id: v.id("raise_employees") },
  handler: async (ctx, args) => {
    const user = await getUserIfOn(ctx);
    if (!user) return null;
    return ctx.db.get(args.id);
  },
});

export const listProgress = query({
  args: { employeeId: v.id("raise_employees") },
  handler: async (ctx, args) => {
    const user = await getUserIfOn(ctx);
    if (!user) return [];
    return ctx.db.query("raise_progress").withIndex("by_employee", (q) => q.eq("employeeId", args.employeeId)).collect();
  },
});

export const listCompletedTasks = query({
  args: { employeeId: v.id("raise_employees") },
  handler: async (ctx, args) => {
    const user = await getUserIfOn(ctx);
    if (!user) return [];
    return ctx.db.query("raise_completed_tasks").withIndex("by_employee", (q) => q.eq("employeeId", args.employeeId)).collect();
  },
});

export const listTasks = query({
  args: {},
  handler: async (ctx) => {
    const user = await getUserIfOn(ctx);
    if (!user) return [];
    return ctx.db.query("raise_tasks").collect();
  },
});

export const listPrizes = query({
  args: {},
  handler: async (ctx) => {
    const user = await getUserIfOn(ctx);
    if (!user) return [];
    return ctx.db.query("raise_prizes").collect();
  },
});

export const listHistory = query({
  args: { employeeId: v.id("raise_employees") },
  handler: async (ctx, args) => {
    const user = await getUserIfOn(ctx);
    if (!user) return [];
    return ctx.db.query("raise_history").withIndex("by_employee", (q) => q.eq("employeeId", args.employeeId)).collect();
  },
});

export const listHistoryByMonth = query({
  args: { month: v.string() },
  handler: async (ctx, args) => {
    const user = await getUserIfOn(ctx);
    if (!user) return [];
    return ctx.db.query("raise_history").withIndex("by_month", (q) => q.eq("month", args.month)).collect();
  },
});

// Full data for a single employee: progress map + completed task ids
export const getEmployeeDetail = query({
  args: { employeeId: v.id("raise_employees") },
  handler: async (ctx, args) => {
    const user = await getUserIfOn(ctx);
    if (!user) return null;
    const [employee, progress, completedTasks, history] = await Promise.all([
      ctx.db.get(args.employeeId),
      ctx.db.query("raise_progress").withIndex("by_employee", (q) => q.eq("employeeId", args.employeeId)).collect(),
      ctx.db.query("raise_completed_tasks").withIndex("by_employee", (q) => q.eq("employeeId", args.employeeId)).collect(),
      ctx.db.query("raise_history").withIndex("by_employee", (q) => q.eq("employeeId", args.employeeId)).collect(),
    ]);
    if (!employee) return null;
    return { employee, progress, completedTasks, history };
  },
});

// ── Employee PIN auth (returns employee id if valid) ─────────────────────────

export const authenticateEmployee = query({
  args: { employeeId: v.id("raise_employees"), pin: v.string() },
  handler: async (ctx, args) => {
    const emp = await ctx.db.get(args.employeeId);
    if (!emp || emp.pin !== args.pin) return null;
    // No signed-in user here, so only the company-wide default can be checked
    if (!(await isFeatureOn(ctx, undefined, "raise_tracker"))) return null;
    return emp._id;
  },
});

// Returns points + eligibility for all employees in one query (for leaderboard)
export const listAllEmployeePoints = query({
  args: {},
  handler: async (ctx) => {
    const user = await getUserIfOn(ctx);
    if (!user) return [];
    const employees = await ctx.db.query("raise_employees").collect();
    const results = await Promise.all(
      employees.map(async (emp) => {
        const [progress, completedTasks] = await Promise.all([
          ctx.db.query("raise_progress").withIndex("by_employee", (q) => q.eq("employeeId", emp._id)).collect(),
          ctx.db.query("raise_completed_tasks").withIndex("by_employee", (q) => q.eq("employeeId", emp._id)).collect(),
        ]);
        return { employeeId: emp._id, progress, completedTasks };
      })
    );
    return results;
  },
});



export const addEmployee = mutation({
  args: {
    name: v.string(),
    role: v.string(),
    pin: v.string(),
    hireDate: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Id<"raise_employees">> => {
    const caller = await requireAdmin(ctx);
    const empId = await ctx.db.insert("raise_employees", {
      ...args,
      notes: "",
      createdBy: caller._id,
    });
    // Seed all requirements as "incomplete"
    await Promise.all(
      REQUIREMENTS.map((r) =>
        ctx.db.insert("raise_progress", {
          employeeId: empId,
          requirementId: r.id,
          status: "incomplete",
          updatedBy: caller._id,
        })
      )
    );
    return empId;
  },
});

export const updateEmployee = mutation({
  args: {
    employeeId: v.id("raise_employees"),
    name: v.optional(v.string()),
    role: v.optional(v.string()),
    pin: v.optional(v.string()),
    hireDate: v.optional(v.string()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const { employeeId, ...updates } = args;
    await ctx.db.patch(employeeId, updates);
  },
});

export const removeEmployee = mutation({
  args: { employeeId: v.id("raise_employees") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    // Delete related records
    const [progress, tasks, history] = await Promise.all([
      ctx.db.query("raise_progress").withIndex("by_employee", (q) => q.eq("employeeId", args.employeeId)).collect(),
      ctx.db.query("raise_completed_tasks").withIndex("by_employee", (q) => q.eq("employeeId", args.employeeId)).collect(),
      ctx.db.query("raise_history").withIndex("by_employee", (q) => q.eq("employeeId", args.employeeId)).collect(),
    ]);
    await Promise.all([
      ...progress.map((p) => ctx.db.delete(p._id)),
      ...tasks.map((t) => ctx.db.delete(t._id)),
      ...history.map((h) => ctx.db.delete(h._id)),
      ctx.db.delete(args.employeeId),
    ]);
  },
});

export const upsertProgress = mutation({
  args: {
    employeeId: v.id("raise_employees"),
    requirementId: v.string(),
    status: v.union(v.literal("complete"), v.literal("pending"), v.literal("incomplete"), v.literal("na")),
    expiryDate: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const caller = await requireAdmin(ctx);
    const existing = await ctx.db
      .query("raise_progress")
      .withIndex("by_employee_and_req", (q) => q.eq("employeeId", args.employeeId).eq("requirementId", args.requirementId))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, { status: args.status, expiryDate: args.expiryDate, updatedBy: caller._id });
    } else {
      await ctx.db.insert("raise_progress", { ...args, updatedBy: caller._id });
    }
  },
});

export const setTaskComplete = mutation({
  args: {
    employeeId: v.id("raise_employees"),
    taskId: v.string(),
    done: v.boolean(),
  },
  handler: async (ctx, args) => {
    const caller = await requireAdmin(ctx);
    const existing = await ctx.db
      .query("raise_completed_tasks")
      .withIndex("by_employee_and_task", (q) => q.eq("employeeId", args.employeeId).eq("taskId", args.taskId))
      .unique();
    if (args.done && !existing) {
      await ctx.db.insert("raise_completed_tasks", { employeeId: args.employeeId, taskId: args.taskId, markedBy: caller._id });
    } else if (!args.done && existing) {
      await ctx.db.delete(existing._id);
    }
  },
});

export const addTask = mutation({
  args: { title: v.string(), points: v.number(), category: v.string() },
  handler: async (ctx, args) => {
    const caller = await requireAdmin(ctx);
    return ctx.db.insert("raise_tasks", { ...args, active: true, createdBy: caller._id });
  },
});

export const updateTask = mutation({
  args: { taskId: v.id("raise_tasks"), active: v.optional(v.boolean()), title: v.optional(v.string()), points: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const { taskId, ...updates } = args;
    await ctx.db.patch(taskId, updates);
  },
});

export const removeTask = mutation({
  args: { taskId: v.id("raise_tasks") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    await ctx.db.delete(args.taskId);
  },
});

export const addPrize = mutation({
  args: { title: v.string(), icon: v.string(), description: v.string() },
  handler: async (ctx, args) => {
    const caller = await requireAdmin(ctx);
    return ctx.db.insert("raise_prizes", { ...args, active: true, createdBy: caller._id });
  },
});

export const updatePrize = mutation({
  args: { prizeId: v.id("raise_prizes"), active: v.optional(v.boolean()), title: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const { prizeId, ...updates } = args;
    await ctx.db.patch(prizeId, updates);
  },
});

export const removePrize = mutation({
  args: { prizeId: v.id("raise_prizes") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    await ctx.db.delete(args.prizeId);
  },
});

export const declareWinner = mutation({
  args: { employeeId: v.id("raise_employees"), month: v.string(), points: v.number() },
  handler: async (ctx, args) => {
    const caller = await requireAdmin(ctx);
    // Upsert history for all employees for this month
    const allEmps = await ctx.db.query("raise_employees").collect();
    for (const emp of allEmps) {
      const existing = await ctx.db
        .query("raise_history")
        .withIndex("by_employee", (q) => q.eq("employeeId", emp._id))
        .collect();
      const monthEntry = existing.find((h) => h.month === args.month);
      const winner = emp._id === args.employeeId;
      if (monthEntry) {
        await ctx.db.patch(monthEntry._id, { winner, recordedBy: caller._id });
      } else {
        // We don't know their pts here so record 0 for non-winners unless they're the winner
        await ctx.db.insert("raise_history", {
          employeeId: emp._id,
          month: args.month,
          points: winner ? args.points : 0,
          winner,
          recordedBy: caller._id,
        });
      }
    }
  },
});

export const seedDefaultData = mutation({
  args: {},
  handler: async (ctx) => {
    const caller = await requireAdmin(ctx);
    // Only seed if no tasks/prizes exist
    const existingTasks = await ctx.db.query("raise_tasks").take(1);
    if (existingTasks.length === 0) {
      const defaultTasks = [
        { title: "Cover a shift on short notice", points: 30, category: "teamwork" },
        { title: "Train a new team member", points: 50, category: "leadership" },
        { title: "Zero late arrivals this month", points: 40, category: "attendance" },
        { title: "Submit an improvement suggestion", points: 25, category: "initiative" },
        { title: "Perfect attendance for a week", points: 35, category: "attendance" },
        { title: "Help with inventory count", points: 20, category: "teamwork" },
      ];
      await Promise.all(defaultTasks.map((t) => ctx.db.insert("raise_tasks", { ...t, active: true, createdBy: caller._id })));
    }
    const existingPrizes = await ctx.db.query("raise_prizes").take(1);
    if (existingPrizes.length === 0) {
      const defaultPrizes = [
        { title: "$25 Gift Card", icon: "🎁", description: "Redeemable at any major retailer" },
        { title: "Extra PTO Day", icon: "🏖️", description: "One paid day off, your choice" },
        { title: "Employee of the Month", icon: "🏆", description: "Plaque displayed in break room" },
      ];
      await Promise.all(defaultPrizes.map((p) => ctx.db.insert("raise_prizes", { ...p, active: true, createdBy: caller._id })));
    }
  },
});
