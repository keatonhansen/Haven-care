import { ConvexError, v } from "convex/values";
import { type QueryCtx } from "./_generated/server";
import { opsMutation as mutation, opsQuery as query } from "./residentServer";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { addDays } from "./handoffLogic.ts";
import { ORDER_TYPE_LABELS } from "./workOrders.ts";
import { canOverride, enforceDacsGate } from "./dacsGate.ts";
import { cprExpiryOf, dacsOf, loadStaffRecords } from "./staffReadinessData.ts";
import { isActiveOn } from "./staffReadinessLogic.ts";
import {
  ASSIGN_LABELS, WORK_ORDER_TYPE, assignProblem, defaultDueDate, isDepartmentKind, pickMaintenanceDirector,
} from "./quickAssignLogic.ts";

const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};

const kindValidator = v.union(
  v.literal("task"), v.literal("care"), v.literal("maintenance"), v.literal("laundry"), v.literal("phone_mount"), v.literal("tv_mount"),
);
const priorityValidator = v.union(v.literal("low"), v.literal("normal"), v.literal("urgent"));

/** Residents, on-shift staff and the Maintenance Director for the Quick Assign pickers. */
export const options = query({
  args: { locationId: v.optional(v.id("locations")), today: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user?.role || user.isActive === false) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId || !/^\d{4}-\d{2}-\d{2}$/.test(args.today)) return null;

    const [residents, staff, onShift] = await Promise.all([
      ctx.db.query("leads").withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "moved_in")).take(500),
      ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(500),
      onShiftIds(ctx, locationId, args.today),
    ]);
    const active = staff.filter((s) => s.isActive !== false && s.role);
    const director = pickMaintenanceDirector(active);
    const badges = await Promise.all(active.map((s) => staffBadges(ctx, s, args.today)));

    return {
      locationId,
      canOverride: canOverride(user),
      residents: residents
        .map((r) => ({ id: r._id, label: `${r.firstName} ${r.lastName}`.trim(), hint: r.unitNumber ? `Unit ${r.unitNumber}` : undefined }))
        .sort((a, b) => a.label.localeCompare(b.label)),
      // On shift first; everyone else stays pickable for things that can wait
      staff: active
        .map((s, i) => ({ id: s._id, label: s.name ?? s.email ?? "Staff", hint: s.title ?? s.department ?? s.role, onShift: onShift.has(s._id), ...badges[i] }))
        .sort((a, b) => Number(b.onShift) - Number(a.onShift) || a.label.localeCompare(b.label)),
      maintenanceDirector: director ? { id: director._id, name: director.name ?? director.email ?? "Maintenance Director" } : null,
    };
  },
});

const MAX_OPEN_PER_STAFF = 50;

async function onShiftIds(ctx: QueryCtx, locationId: Id<"locations">, today: string): Promise<Set<Id<"users">>> {
  const [punchesToday, punchesYesterday] = await Promise.all([
    ctx.db.query("time_punches").withIndex("by_location_and_work_date", (q) => q.eq("locationId", locationId).eq("workDate", today)).take(500),
    ctx.db.query("time_punches").withIndex("by_location_and_work_date", (q) => q.eq("locationId", locationId).eq("workDate", addDays(today, -1))).take(500),
  ]);
  return new Set([...punchesToday, ...punchesYesterday].filter((p) => !p.clockOutAt).map((p) => p.userId));
}

/** DACS and CPR state plus open-task load, shown on staff cards and in the picker. */
async function staffBadges(ctx: QueryCtx, s: Doc<"users">, today: string) {
  const [records, open] = await Promise.all([
    loadStaffRecords(ctx, s),
    ctx.db.query("tasks").withIndex("by_assigned", (q) => q.eq("assignedTo", s._id)).order("desc").take(MAX_OPEN_PER_STAFF),
  ]);
  const openTasks = open.filter((t) => t.status === "todo" || t.status === "in_progress");
  return {
    dacs: dacsOf(records, today).status,
    cprActive: isActiveOn(cprExpiryOf(records), today),
    openTasks: openTasks.length,
    urgentTasks: openTasks.filter((t) => t.priority === "urgent").length,
  };
}

const TASK_STATUSES = ["todo", "in_progress", "done", "cancelled"] as const;
type TaskStatus = (typeof TASK_STATUSES)[number];
const MAX_BOARD_TASKS = 200;

/**
 * Staff & Task Board: every staff card with live load and DACS / CPR badges, and the
 * community's tasks filtered by status, department and assignee on the server.
 */
export const board = query({
  args: {
    locationId: v.optional(v.id("locations")),
    today: v.string(),
    status: v.optional(v.union(v.literal("open"), ...TASK_STATUSES.map((s) => v.literal(s)))),
    department: v.optional(v.string()),
    assignee: v.optional(v.union(v.id("users"), v.literal("unassigned"))),
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user?.role || user.isActive === false) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId || !/^\d{4}-\d{2}-\d{2}$/.test(args.today)) return null;

    const [staff, onShift, residents] = await Promise.all([
      ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(500),
      onShiftIds(ctx, locationId, args.today),
      ctx.db.query("leads").withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "moved_in")).take(500),
    ]);
    const active = staff.filter((s) => s.isActive !== false && s.role && s.role !== "corporate");
    const badges = await Promise.all(active.map((s) => staffBadges(ctx, s, args.today)));
    const cards = active.map((s, i) => ({
      id: s._id, name: s.name ?? s.email ?? "Staff", role: s.role ?? null, department: s.department ?? null, title: s.title ?? null,
      onShift: onShift.has(s._id), ...badges[i],
    })).sort((a, b) => Number(b.onShift) - Number(a.onShift) || b.openTasks - a.openTasks || a.name.localeCompare(b.name));

    const departments = [...new Set(active.map((s) => s.department).filter((d): d is string => !!d))].sort();
    const inDept = (id: Id<"users"> | undefined) => !args.department || active.find((s) => s._id === id)?.department === args.department;
    const statusOk = (s: TaskStatus) => !args.status || (args.status === "open" ? s === "todo" || s === "in_progress" : s === args.status);

    // Tasks belong to a community through their assignee or their resident
    const assignees = args.assignee && args.assignee !== "unassigned" ? active.filter((s) => s._id === args.assignee) : active;
    const byAssignee = args.assignee === "unassigned" ? [] : (await Promise.all(
      assignees.filter((s) => inDept(s._id)).map((s) => ctx.db.query("tasks").withIndex("by_assigned", (q) => q.eq("assignedTo", s._id)).order("desc").take(MAX_OPEN_PER_STAFF)),
    )).flat();
    const byResident = args.assignee && args.assignee !== "unassigned" ? [] : (await Promise.all(
      residents.map((r) => ctx.db.query("tasks").withIndex("by_lead", (q) => q.eq("leadId", r._id)).order("desc").take(20)),
    )).flat().filter((t) => !t.assignedTo && !args.department);

    const seen = new Set<string>();
    const names = new Map(active.map((s) => [s._id, s.name ?? "Staff"]));
    const residentNames = new Map(residents.map((r) => [r._id, `${r.firstName} ${r.lastName}`.trim()]));
    const tasks = [...byAssignee, ...byResident]
      .filter((t) => statusOk(t.status) && !seen.has(t._id) && seen.add(t._id))
      .sort((a, b) => b._creationTime - a._creationTime)
      .slice(0, MAX_BOARD_TASKS)
      .map((t) => ({
        id: t._id, title: t.title, status: t.status, priority: t.priority, dueDate: t.dueDate ?? null,
        assigneeId: t.assignedTo ?? null, assigneeName: t.assignedTo ? names.get(t.assignedTo) ?? "Staff" : null,
        residentName: t.leadId ? residentNames.get(t.leadId) ?? null : null,
      }));
    return { locationId, staff: cards, departments, tasks, truncated: tasks.length >= MAX_BOARD_TASKS };
  },
});

/**
 * One drawer for every quick request. Tasks and care items become tasks on the resident;
 * department requests become tracked work orders routed to the Maintenance Director.
 */
export const create = mutation({
  args: {
    kind: kindValidator,
    title: v.string(),
    details: v.optional(v.string()),
    leadId: v.optional(v.id("leads")),
    assignedTo: v.optional(v.id("users")),
    priority: priorityValidator,
    dueDate: v.optional(v.string()),
    today: v.string(),
    locationId: v.optional(v.id("locations")),
    // Supervised Onboarding Override when the assignee's DACS isn't cleared (admin only)
    overrideReason: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ type: "task"; id: Id<"tasks"> } | { type: "work_order"; id: Id<"work_orders">; assigneeName: string | null }> => {
    const user = await getCurrentUser(ctx);
    if (!user?.role || user.isActive === false) return fail("UNAUTHENTICATED", "Please sign in as staff");
    const problem = assignProblem({ kind: args.kind, title: args.title, details: args.details, hasResident: !!args.leadId, dueDate: args.dueDate });
    if (problem) return fail("BAD_REQUEST", problem);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.today)) return fail("BAD_REQUEST", "Invalid date");

    const lead = args.leadId ? await ctx.db.get("leads", args.leadId) : null;
    if (args.leadId && !lead) return fail("NOT_FOUND", "Resident not found");
    const locationId = lead?.locationId ?? (await resolveLocation(ctx, user, args.locationId));
    if (!locationId) return fail("BAD_REQUEST", "Choose a community first");
    if (user.role !== "corporate" && locationId !== user.locationId) return fail("FORBIDDEN", "That resident is at another community");

    if (args.assignedTo) {
      const assignee = await ctx.db.get("users", args.assignedTo);
      if (!assignee || assignee.isActive === false) return fail("NOT_FOUND", "That staff member isn't available");
      if (assignee.role !== "corporate" && assignee.locationId !== locationId) return fail("BAD_REQUEST", "Pick someone at this community");
      // Resident work done alone needs DACS clearance (UCA 26B-2-120)
      if (!isDepartmentKind(args.kind) || lead) {
        await enforceDacsGate(ctx, {
          caller: user, staff: assignee, onDate: args.today, overrideReason: args.overrideReason, resourceType: "task",
          context: `${ASSIGN_LABELS[args.kind].toLowerCase()} "${args.title.trim()}"${lead ? ` for ${lead.firstName} ${lead.lastName}` : ""}`,
        });
      }
    }

    const title = args.title.trim();
    const details = args.details?.trim() || undefined;
    const residentName = lead ? `${lead.firstName} ${lead.lastName}`.trim() : undefined;

    if (!isDepartmentKind(args.kind)) {
      const prefix = args.kind === "care" ? "Care: " : "";
      const id = await ctx.db.insert("tasks", {
        title: `${prefix}${title}`, description: details, priority: args.priority, dueDate: args.dueDate,
        assignedTo: args.assignedTo, leadId: lead?._id, status: "todo", createdBy: user._id,
      });
      if (args.assignedTo && args.assignedTo !== user._id) {
        await ctx.db.insert("notifications", {
          userId: args.assignedTo, type: "task", title: `New ${ASSIGN_LABELS[args.kind].toLowerCase()}`,
          body: `${title}${residentName ? ` for ${residentName}` : ""}`, leadId: lead?._id, createdBy: user._id,
        });
      }
      await logAction(ctx, {
        action: "quick_assign.task", resourceType: "task", resourceId: id, resourceLabel: residentName ?? title, leadId: lead?._id,
        description: `${user.name ?? "Staff"} assigned ${ASSIGN_LABELS[args.kind].toLowerCase()}: ${title}`,
      });
      return { type: "task", id };
    }

    // Department request: always lands with the Maintenance Director unless someone else was picked
    const staff = await ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(500);
    const director = pickMaintenanceDirector(staff);
    const assigneeId = args.assignedTo ?? director?._id;
    const assignee = assigneeId ? staff.find((s) => s._id === assigneeId) ?? (await ctx.db.get("users", assigneeId)) : null;
    const orderType = WORK_ORDER_TYPE[args.kind];
    const dueDate = args.dueDate ?? defaultDueDate(args.today, args.priority);
    const id = await ctx.db.insert("work_orders", {
      leadId: lead?._id, locationId, residentName, unitNumber: lead?.unitNumber, orderType, priority: args.priority,
      description: details ? `${title}\n\n${details}` : title, status: "open", assignedTo: assigneeId, dueDate, createdBy: user._id,
    });

    const label = ORDER_TYPE_LABELS[orderType] ?? ASSIGN_LABELS[args.kind];
    const body = `${title}${residentName ? ` · ${residentName}${lead?.unitNumber ? `, Unit ${lead.unitNumber}` : ""}` : ""} · due ${dueDate}`;
    const notify = new Set(staff.filter((s) => s.isActive !== false && (s.role === "maintenance" || s.role === "admin")).map((s) => s._id));
    if (assigneeId) notify.add(assigneeId);
    notify.delete(user._id);
    for (const recipient of notify) {
      await ctx.db.insert("notifications", {
        userId: recipient, type: "work_order", title: `New Work Order: ${label}`, body, leadId: lead?._id, workOrderId: id, createdBy: user._id,
      });
    }
    await logAction(ctx, {
      action: "quick_assign.work_order", resourceType: "work_order", resourceId: id, resourceLabel: residentName ?? label, leadId: lead?._id,
      after: { orderType, priority: args.priority, dueDate, assignedTo: assignee?.name ?? null },
      description: `${user.name ?? "Staff"} sent a ${label.toLowerCase()} request to ${assignee?.name ?? "maintenance"}: ${title}`,
    });
    return { type: "work_order", id, assigneeName: assignee?.name ?? null };
  },
});
