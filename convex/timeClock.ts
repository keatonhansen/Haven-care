import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, isCorporate } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import {
  MAX_BREAKS, PERIOD_DAYS, SHIFT_MATCH_WINDOW_MINUTES, addDays, isMissedClockOut, isOverlong, lateMinutes,
  localDate, nocMinutes, payPeriodFor, periodTotals, shiftWindow, workedMinutes, type WeekTotal,
} from "./timeClockLogic.ts";

import { can } from "./permissionGuard.ts";

const MAX_PUNCHES = 2000;
const MAX_STAFF = 500;

const fail = (code: string, message: string) => new ConvexError({ code, message });

async function requireUser(ctx: QueryCtx | MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) throw fail("UNAUTHENTICATED", "Not authenticated");
  return user;
}

async function requireManager(ctx: QueryCtx | MutationCtx, user: Doc<"users">) {
  if (!(await can(ctx, user, "time_clock", "manage"))) throw fail("FORBIDDEN", "Only managers can review timesheets");
}

async function openPunch(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
  const latest = await ctx.db
    .query("time_punches")
    .withIndex("by_user_and_clock_in", (q) => q.eq("userId", userId))
    .order("desc")
    .first();
  return latest && !latest.clockOutAt ? latest : null;
}

async function requireOpenPunch(ctx: MutationCtx, userId: Id<"users">) {
  const punch = await openPunch(ctx, userId);
  if (!punch) throw fail("BAD_REQUEST", "You're not clocked in");
  return punch;
}

/** Staff the caller manages: their own community, or any for corporate. */
async function requireManagedStaff(ctx: MutationCtx, manager: Doc<"users">, userId: Id<"users">) {
  const staff = await ctx.db.get(userId);
  if (!staff) throw fail("NOT_FOUND", "Staff member not found");
  if (!isCorporate(manager) && staff.locationId !== manager.locationId) throw fail("FORBIDDEN", "That staff member works at another community");
  if (!isCorporate(manager) && staff._id === manager._id) throw fail("FORBIDDEN", "Another manager needs to approve or change your own time");
  if (!staff.locationId) throw fail("BAD_REQUEST", "That staff member isn't assigned to a community");
  return { staff, locationId: staff.locationId };
}

async function shiftsOn(ctx: QueryCtx | MutationCtx, userId: Id<"users">, dates: string[]) {
  const lists = await Promise.all(
    dates.map((date) => ctx.db.query("staff_shifts").withIndex("by_user_and_date", (q) => q.eq("userId", userId).eq("date", date)).take(10)),
  );
  return lists.flat();
}

/** Clears a sign-off when the punches under it change, so managers re-review. */
async function clearApproval(ctx: MutationCtx, userId: Id<"users">, workDate: string) {
  const { start } = payPeriodFor(workDate);
  const approval = await ctx.db
    .query("timesheet_approvals")
    .withIndex("by_user_and_period", (q) => q.eq("userId", userId).eq("periodStart", start))
    .unique();
  if (approval) await ctx.db.delete(approval._id);
}

// ── Staff self-service ──────────────────────────────────────────────────────

export const mine = query({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const period = payPeriodFor(args.today);
    const punches = await ctx.db
      .query("time_punches")
      .withIndex("by_user_and_work_date", (q) => q.eq("userId", user._id).gte("workDate", period.start).lte("workDate", period.end))
      .take(200);
    const open = await openPunch(ctx, user._id);
    const shifts = await shiftsOn(ctx, user._id, [addDays(args.today, -1), args.today, addDays(args.today, 1)]);
    const approval = await ctx.db
      .query("timesheet_approvals")
      .withIndex("by_user_and_period", (q) => q.eq("userId", user._id).eq("periodStart", period.start))
      .unique();
    return {
      hasLocation: !!user.locationId,
      canManage: await can(ctx, user, "time_clock", "manage"),
      period,
      open,
      // An older open punch from a previous period still needs to show up
      punches: open && !punches.some((p) => p._id === open._id) ? [open, ...punches] : punches,
      shifts: shifts.sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime)),
      approvedAt: approval?.approvedAt ?? null,
    };
  },
});

export const clockIn = mutation({
  args: { tzOffsetMinutes: v.number(), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user.locationId) throw fail("BAD_REQUEST", "Your account isn't assigned to a community yet");
    if (await openPunch(ctx, user._id)) throw fail("CONFLICT", "You're already clocked in");

    const nowMs = Date.now();
    const workDate = localDate(nowMs, args.tzOffsetMinutes);
    // Match the scheduled shift closest to now (yesterday covers overnight shifts)
    const candidates = (await shiftsOn(ctx, user._id, [addDays(workDate, -1), workDate, addDays(workDate, 1)]))
      .map((s) => ({ s, ...shiftWindow(s.date, s.startTime, s.endTime, args.tzOffsetMinutes) }))
      .filter((c) => Math.abs(nowMs - c.startMs) <= SHIFT_MATCH_WINDOW_MINUTES * 60_000 || (nowMs >= c.startMs && nowMs < c.endMs))
      .sort((a, b) => Math.abs(nowMs - a.startMs) - Math.abs(nowMs - b.startMs));
    const match = candidates.length > 0 ? candidates[0] : null;

    const id = await ctx.db.insert("time_punches", {
      userId: user._id,
      locationId: user.locationId,
      workDate,
      clockInAt: new Date(nowMs).toISOString(),
      breaks: [],
      shiftId: match?.s._id,
      scheduledStartAt: match ? new Date(match.startMs).toISOString() : undefined,
      scheduledEndAt: match ? new Date(match.endMs).toISOString() : undefined,
      note: args.note?.trim() || undefined,
      source: "self",
    });
    await clearApproval(ctx, user._id, workDate);
    return { late: match ? lateMinutes(nowMs, match.startMs) : 0, scheduled: !!match, id };
  },
});

export const startBreak = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const punch = await requireOpenPunch(ctx, user._id);
    if (punch.breaks.some((b) => !b.endAt)) throw fail("CONFLICT", "You're already on break");
    if (punch.breaks.length >= MAX_BREAKS) throw fail("BAD_REQUEST", "Too many breaks on one shift. Ask a manager to fix your time.");
    await ctx.db.patch(punch._id, { breaks: [...punch.breaks, { startAt: new Date().toISOString() }] });
    return null;
  },
});

export const endBreak = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const punch = await requireOpenPunch(ctx, user._id);
    if (!punch.breaks.some((b) => !b.endAt)) throw fail("BAD_REQUEST", "You're not on break");
    const now = new Date().toISOString();
    await ctx.db.patch(punch._id, { breaks: punch.breaks.map((b) => (b.endAt ? b : { ...b, endAt: now })) });
    return null;
  },
});

export const clockOut = mutation({
  args: { note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const punch = await requireOpenPunch(ctx, user._id);
    const now = new Date().toISOString();
    const note = [punch.note, args.note?.trim()].filter(Boolean).join(" · ") || undefined;
    await ctx.db.patch(punch._id, {
      clockOutAt: now,
      breaks: punch.breaks.map((b) => (b.endAt ? b : { ...b, endAt: now })),
      note,
    });
    await clearApproval(ctx, user._id, punch.workDate);
    return { minutes: workedMinutes({ ...punch, clockOutAt: now }, Date.now()) };
  },
});

// ── Manager timesheets ──────────────────────────────────────────────────────

export type TimesheetException =
  | { kind: "late"; date: string; minutes: number; punchId: Id<"time_punches"> }
  | { kind: "missed_out"; date: string; punchId: Id<"time_punches"> }
  | { kind: "overlong"; date: string; punchId: Id<"time_punches"> }
  | { kind: "no_show"; date: string; shiftTime: string }
  | { kind: "unscheduled"; date: string; punchId: Id<"time_punches"> };

export type PunchRow = Doc<"time_punches"> & { minutes: number; nocMinutes: number; lateMinutes: number };

export type TimesheetRow = {
  userId: Id<"users">;
  name: string;
  role: string | null;
  title: string | null;
  punches: PunchRow[];
  scheduledMinutes: number;
  totals: { total: number; regular: number; overtime: number; noc: number; weeks: WeekTotal[] };
  exceptions: TimesheetException[];
  clockedIn: boolean;
  approval: { approvedAt: string; approvedByName: string } | null;
};

export const timesheets = query({
  args: { locationId: v.optional(v.id("locations")), periodStart: v.string(), tzOffsetMinutes: v.number() },
  handler: async (ctx, args): Promise<{ locationId: Id<"locations"> | null; period: { start: string; end: string }; rows: TimesheetRow[] } | null> => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "time_clock", "manage"))) return null;
    const period = payPeriodFor(args.periodStart);
    const locationId = isCorporate(user) ? args.locationId ?? user.locationId ?? null : user.locationId ?? null;
    if (!locationId) return { locationId: null, period, rows: [] };

    const nowMs = Date.now();
    const staff = await ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(MAX_STAFF);
    const staffById = new Map(staff.map((s) => [s._id, s]));
    const punches = await ctx.db
      .query("time_punches")
      .withIndex("by_location_and_work_date", (q) => q.eq("locationId", locationId).gte("workDate", period.start).lte("workDate", period.end))
      .take(MAX_PUNCHES);
    const dates = Array.from({ length: PERIOD_DAYS }, (_, i) => addDays(period.start, i));
    const shifts = (await Promise.all(dates.map((date) => ctx.db.query("staff_shifts").withIndex("by_date", (q) => q.eq("date", date)).take(500))))
      .flat()
      .filter((s) => staffById.has(s.userId));
    const approvals = await ctx.db
      .query("timesheet_approvals")
      .withIndex("by_location_and_period", (q) => q.eq("locationId", locationId).eq("periodStart", period.start))
      .take(MAX_STAFF);
    const approverIds = [...new Set(approvals.map((a) => a.approvedBy))];
    const approvers = new Map((await Promise.all(approverIds.map((id) => ctx.db.get(id)))).flatMap((u) => (u ? [[u._id, u.name ?? "Manager"] as const] : [])));

    const userIds = new Set([...punches.map((p) => p.userId), ...shifts.map((s) => s.userId)]);
    const rows: TimesheetRow[] = [];
    for (const userId of userIds) {
      // Staff who moved communities still show for punches made here
      const person = staffById.get(userId) ?? (await ctx.db.get(userId));
      const mine = punches.filter((p) => p.userId === userId).sort((a, b) => a.clockInAt.localeCompare(b.clockInAt));
      const myShifts = shifts.filter((s) => s.userId === userId);
      const punchRows: PunchRow[] = mine.map((p) => ({
        ...p,
        minutes: workedMinutes(p, nowMs),
        nocMinutes: nocMinutes(p, nowMs, args.tzOffsetMinutes),
        lateMinutes: p.scheduledStartAt ? lateMinutes(Date.parse(p.clockInAt), Date.parse(p.scheduledStartAt)) : 0,
      }));

      const exceptions: TimesheetException[] = [];
      for (const p of punchRows) {
        if (p.lateMinutes > 0) exceptions.push({ kind: "late", date: p.workDate, minutes: p.lateMinutes, punchId: p._id });
        if (isMissedClockOut(p, nowMs)) exceptions.push({ kind: "missed_out", date: p.workDate, punchId: p._id });
        if (isOverlong(p)) exceptions.push({ kind: "overlong", date: p.workDate, punchId: p._id });
        if (!p.shiftId && myShifts.length > 0) exceptions.push({ kind: "unscheduled", date: p.workDate, punchId: p._id });
      }
      let scheduledMinutes = 0;
      for (const s of myShifts) {
        const w = shiftWindow(s.date, s.startTime, s.endTime, args.tzOffsetMinutes);
        scheduledMinutes += Math.round((w.endMs - w.startMs) / 60_000);
        const worked = mine.some((p) => p.shiftId === s._id || (!p.shiftId && p.workDate === s.date));
        if (!worked && w.endMs < nowMs) exceptions.push({ kind: "no_show", date: s.date, shiftTime: `${s.startTime}–${s.endTime}` });
      }

      const byDay = new Map<string, number>();
      for (const p of punchRows) byDay.set(p.workDate, (byDay.get(p.workDate) ?? 0) + p.minutes);
      const approval = approvals.find((a) => a.userId === userId);
      rows.push({
        userId,
        name: person?.name ?? "Unknown staff",
        role: person?.role ?? null,
        title: person?.title ?? null,
        punches: punchRows,
        scheduledMinutes,
        totals: {
          ...periodTotals([...byDay].map(([date, minutes]) => ({ date, minutes })), period.start),
          noc: punchRows.reduce((s, p) => s + p.nocMinutes, 0),
        },
        exceptions: exceptions.sort((a, b) => a.date.localeCompare(b.date)),
        clockedIn: mine.some((p) => !p.clockOutAt),
        approval: approval ? { approvedAt: approval.approvedAt, approvedByName: approvers.get(approval.approvedBy) ?? "Manager" } : null,
      });
    }
    rows.sort((a, b) => a.name.localeCompare(b.name));
    return { locationId, period, rows };
  },
});

function validateTimes(clockInAt: string, clockOutAt: string | undefined, breakMinutes: number | undefined) {
  const inMs = Date.parse(clockInAt);
  if (!Number.isFinite(inMs)) throw fail("BAD_REQUEST", "Enter a valid clock-in time");
  if (inMs > Date.now() + 60_000) throw fail("BAD_REQUEST", "Clock-in can't be in the future");
  if (clockOutAt !== undefined) {
    const outMs = Date.parse(clockOutAt);
    if (!Number.isFinite(outMs) || outMs <= inMs) throw fail("BAD_REQUEST", "Clock-out must be after clock-in");
    if (outMs - inMs > 24 * 3_600_000) throw fail("BAD_REQUEST", "A shift can't be longer than 24 hours");
    if (breakMinutes !== undefined && breakMinutes * 60_000 >= outMs - inMs) throw fail("BAD_REQUEST", "Break time is longer than the shift");
  }
  if (breakMinutes !== undefined && (!Number.isInteger(breakMinutes) || breakMinutes < 0)) throw fail("BAD_REQUEST", "Break minutes must be a whole number");
}

const punchEditArgs = {
  clockInAt: v.string(),
  clockOutAt: v.optional(v.string()),
  breakMinutes: v.optional(v.number()),
  reason: v.string(),
  tzOffsetMinutes: v.number(),
};

export const editPunch = mutation({
  args: { punchId: v.id("time_punches"), ...punchEditArgs },
  handler: async (ctx, args) => {
    const manager = await requireUser(ctx);
    await requireManager(ctx, manager);
    const punch = await ctx.db.get(args.punchId);
    if (!punch) throw fail("NOT_FOUND", "Punch not found");
    const { staff } = await requireManagedStaff(ctx, manager, punch.userId);
    if (!args.reason.trim()) throw fail("BAD_REQUEST", "Add a reason for the change");
    validateTimes(args.clockInAt, args.clockOutAt, args.breakMinutes);

    const workDate = localDate(Date.parse(args.clockInAt), args.tzOffsetMinutes);
    const now = new Date().toISOString();
    await ctx.db.patch(punch._id, {
      clockInAt: new Date(args.clockInAt).toISOString(),
      clockOutAt: args.clockOutAt ? new Date(args.clockOutAt).toISOString() : undefined,
      // Closing an open punch also closes any open break
      breaks: args.clockOutAt ? punch.breaks.map((b) => (b.endAt ? b : { ...b, endAt: args.clockOutAt })) : punch.breaks,
      manualBreakMinutes: args.breakMinutes,
      workDate,
      editedBy: manager._id,
      editedAt: now,
      editReason: args.reason.trim(),
    });
    await clearApproval(ctx, punch.userId, punch.workDate);
    if (workDate !== punch.workDate) await clearApproval(ctx, punch.userId, workDate);
    await logAction(ctx, {
      action: "update", resourceType: "time_punch", resourceId: punch._id, resourceLabel: staff.name ?? "Staff",
      before: { clockInAt: punch.clockInAt, clockOutAt: punch.clockOutAt ?? null },
      after: { clockInAt: args.clockInAt, clockOutAt: args.clockOutAt ?? null, breakMinutes: args.breakMinutes ?? null },
      description: `Edited time punch for ${staff.name ?? "staff"}: ${args.reason.trim()}`,
    });
    return null;
  },
});

export const addPunch = mutation({
  args: { userId: v.id("users"), ...punchEditArgs, clockOutAt: v.string() },
  handler: async (ctx, args) => {
    const manager = await requireUser(ctx);
    await requireManager(ctx, manager);
    const { staff, locationId } = await requireManagedStaff(ctx, manager, args.userId);
    if (!args.reason.trim()) throw fail("BAD_REQUEST", "Add a reason for the missed punch");
    validateTimes(args.clockInAt, args.clockOutAt, args.breakMinutes);
    const workDate = localDate(Date.parse(args.clockInAt), args.tzOffsetMinutes);
    const now = new Date().toISOString();
    const id = await ctx.db.insert("time_punches", {
      userId: staff._id, locationId, workDate,
      clockInAt: new Date(args.clockInAt).toISOString(),
      clockOutAt: new Date(args.clockOutAt).toISOString(),
      breaks: [],
      manualBreakMinutes: args.breakMinutes ?? 0,
      source: "manager",
      editedBy: manager._id, editedAt: now, editReason: args.reason.trim(),
    });
    await clearApproval(ctx, staff._id, workDate);
    await logAction(ctx, {
      action: "create", resourceType: "time_punch", resourceId: id, resourceLabel: staff.name ?? "Staff",
      description: `Added missed punch for ${staff.name ?? "staff"} on ${workDate}: ${args.reason.trim()}`,
    });
    return id;
  },
});

export const deletePunch = mutation({
  args: { punchId: v.id("time_punches"), reason: v.string() },
  handler: async (ctx, args) => {
    const manager = await requireUser(ctx);
    await requireManager(ctx, manager);
    const punch = await ctx.db.get(args.punchId);
    if (!punch) throw fail("NOT_FOUND", "Punch not found");
    const { staff } = await requireManagedStaff(ctx, manager, punch.userId);
    if (!args.reason.trim()) throw fail("BAD_REQUEST", "Add a reason for removing the punch");
    await ctx.db.delete(punch._id);
    await clearApproval(ctx, punch.userId, punch.workDate);
    await logAction(ctx, {
      action: "delete", resourceType: "time_punch", resourceId: punch._id, resourceLabel: staff.name ?? "Staff",
      before: { clockInAt: punch.clockInAt, clockOutAt: punch.clockOutAt ?? null },
      description: `Removed time punch for ${staff.name ?? "staff"} on ${punch.workDate}: ${args.reason.trim()}`,
    });
    return null;
  },
});

export const approve = mutation({
  args: { userIds: v.array(v.id("users")), periodStart: v.string() },
  handler: async (ctx, args): Promise<{ approved: number; skipped: number }> => {
    const manager = await requireUser(ctx);
    await requireManager(ctx, manager);
    if (args.userIds.length > MAX_STAFF) throw fail("BAD_REQUEST", "Too many timesheets at once");
    const period = payPeriodFor(args.periodStart);
    const now = new Date().toISOString();
    let approved = 0;
    let skipped = 0;
    for (const userId of args.userIds) {
      if (userId === manager._id && !isCorporate(manager)) { skipped++; continue; }
      const { staff, locationId } = await requireManagedStaff(ctx, manager, userId);
      const punches = await ctx.db
        .query("time_punches")
        .withIndex("by_user_and_work_date", (q) => q.eq("userId", userId).gte("workDate", period.start).lte("workDate", period.end))
        .take(200);
      // An open punch means the hours aren't final yet
      if (punches.some((p) => !p.clockOutAt)) { skipped++; continue; }
      const existing = await ctx.db
        .query("timesheet_approvals")
        .withIndex("by_user_and_period", (q) => q.eq("userId", userId).eq("periodStart", period.start))
        .unique();
      if (existing) continue;
      const minutes = punches.reduce((s, p) => s + workedMinutes(p, Date.now()), 0);
      await ctx.db.insert("timesheet_approvals", {
        userId, locationId, periodStart: period.start, approvedBy: manager._id, approvedAt: now, approvedMinutes: minutes,
      });
      await logAction(ctx, {
        action: "approve", resourceType: "timesheet", resourceId: userId, resourceLabel: staff.name ?? "Staff",
        description: `Approved timesheet for ${staff.name ?? "staff"} (${period.start} to ${period.end})`,
      });
      approved++;
    }
    return { approved, skipped };
  },
});

export const unapprove = mutation({
  args: { userId: v.id("users"), periodStart: v.string() },
  handler: async (ctx, args) => {
    const manager = await requireUser(ctx);
    await requireManager(ctx, manager);
    const { staff } = await requireManagedStaff(ctx, manager, args.userId);
    const period = payPeriodFor(args.periodStart);
    await clearApproval(ctx, args.userId, period.start);
    await logAction(ctx, {
      action: "update", resourceType: "timesheet", resourceId: args.userId, resourceLabel: staff.name ?? "Staff",
      description: `Reopened timesheet for ${staff.name ?? "staff"} (${period.start} to ${period.end})`,
    });
    return null;
  },
});
