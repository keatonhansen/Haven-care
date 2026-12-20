// Phase 4 staff readiness: DACS, TB, CPR/First Aid/Heimlich, 30-day orientation checklist,
// 16-hour 1:1 job training and the annual training matrix (Utah R432-270-9, -16(3), -27(1)).
import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, isCorporate, resolveLocation } from "./locationScope.ts";
import { can } from "./permissionGuard.ts";
import { logAction } from "./auditLog.ts";
import { isValidDate } from "./clinicalReviewLogic.ts";
import { diffFields } from "./surveyLogic.ts";
import { UTAH_TRAINING_TOPICS } from "./staffCompliance.ts";
import { communityStaff, cprCoverage, cprExpiryOf, dacsFor, needsSecureHours, staffReadinessInput, type CprCoverage } from "./staffReadinessData.ts";
import {
  CPE_TOPICS, ORIENTATION_TOPICS, cpeState, dacsDue, dacsProblem, dacsStatusValidator, isActiveOn, isDay, oneOnOneProgress,
  orientationProgress, orientationTopicValidator, sessionProblem, signOffProblem, tbDue, tbMethodValidator, tbNextDue, tbResultValidator,
  trainingCellState, type CellState, type DacsState, type OneOnOneProgress, type OrientationProgress,
} from "./staffReadinessLogic.ts";
import type { ItemStatus } from "./surveyReadinessLogic.ts";

const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};

/** HR, nursing leadership and administrators keep personnel readiness records. */
async function canManageReadiness(ctx: QueryCtx | MutationCtx, user: Doc<"users">): Promise<boolean> {
  return (await can(ctx, user, "personnel_files", "edit")) || (await can(ctx, user, "training", "manage"));
}

async function requireManager(ctx: MutationCtx, staffId: Id<"users">) {
  const user = await getCurrentUser(ctx);
  if (!user?.role || user.isActive === false) return fail("UNAUTHENTICATED", "Please sign in as staff");
  if (!(await canManageReadiness(ctx, user))) return fail("FORBIDDEN", "You don't have access to staff readiness records");
  const staff = await ctx.db.get("users", staffId);
  if (!staff) return fail("NOT_FOUND", "Staff member not found");
  if (!isCorporate(user) && staff.locationId !== user.locationId) return fail("FORBIDDEN", "That staff member is at another community");
  return { user, staff };
}

async function readinessRow(ctx: MutationCtx, staff: Doc<"users">) {
  return ctx.db.query("staff_readiness").withIndex("by_user", (q) => q.eq("userId", staff._id)).unique();
}

/** Patch the employee's readiness row, creating it on first save. */
async function upsertRow(ctx: MutationCtx, staff: Doc<"users">, by: Doc<"users">, fields: Partial<Doc<"staff_readiness">>) {
  const existing = await readinessRow(ctx, staff);
  const stamp = { updatedAt: new Date().toISOString(), updatedBy: by._id };
  if (existing) {
    await ctx.db.patch("staff_readiness", existing._id, { ...fields, ...stamp });
    return existing;
  }
  await ctx.db.insert("staff_readiness", { userId: staff._id, locationId: staff.locationId, ...fields, ...stamp });
  return null;
}

const staffLabel = (s: Doc<"users">) => s.name ?? s.email ?? "Staff";

// ─── Queries ──────────────────────────────────────────────────────────────────

export type ReadinessRow = {
  userId: Id<"users">;
  name: string;
  role: string | null;
  department: string | null;
  title: string | null;
  hireDate: string | null;
  isAdministrator: boolean;
  dacs: DacsState & { due: { status: ItemStatus; detail: string; dueDate: string | null }; number: string | null };
  tb: { status: ItemStatus; detail: string; dueDate: string | null; nextDue: string | null };
  cpr: { expiresOn: string | null; active: boolean };
  firstAid: { expiresOn: string | null; active: boolean };
  heimlich: { expiresOn: string | null; active: boolean };
  orientation: OrientationProgress;
  oneOnOne: OneOnOneProgress;
  training: { done: number; total: number; doneTopics: string[]; state: CellState };
  cpe: { state: CellState; detail: string } | null;
};

export type ReadinessBoard = { locationId: Id<"locations">; year: number; canEdit: boolean; secureRequired: boolean; rows: ReadinessRow[] };

const lifeSafety = (exp: string | undefined, today: string) => ({ expiresOn: exp ?? null, active: isActiveOn(exp, today) });

/** Every active employee's readiness at one community. */
export const board = query({
  args: { locationId: v.optional(v.id("locations")), today: v.string() },
  handler: async (ctx, args): Promise<ReadinessBoard | null> => {
    const user = await getCurrentUser(ctx);
    if (!user?.role || user.isActive === false || !isValidDate(args.today)) return null;
    if (!(await canManageReadiness(ctx, user))) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return null;
    const location = await ctx.db.get("locations", locationId);
    const secureRequired = needsSecureHours(location);
    const year = Number(args.today.slice(0, 4));
    const staff = await communityStaff(ctx, locationId);
    const rows = await Promise.all(staff.map(async (u): Promise<ReadinessRow> => {
      const input = await staffReadinessInput(ctx, u, year, args.today, secureRequired);
      const r = input.records.readiness;
      return {
        userId: u._id, name: input.name, role: u.role ?? null, department: u.department ?? null, title: u.title ?? null,
        hireDate: input.hireDate ?? null, isAdministrator: input.isAdministrator,
        dacs: { ...input.dacs, due: dacsDue(input.dacs, args.today), number: r?.dacsNumber ?? null },
        tb: { ...tbDue(input.tb, args.today), nextDue: tbNextDue(input.tb) },
        cpr: lifeSafety(cprExpiryOf(input.records), args.today),
        firstAid: lifeSafety(r?.firstAidExpiresOn, args.today),
        heimlich: lifeSafety(r?.heimlichExpiresOn, args.today),
        orientation: orientationProgress(input.orientation, args.today),
        oneOnOne: oneOnOneProgress(input.oneOnOne, args.today),
        training: {
          done: input.trainingDone, total: input.trainingTotal, doneTopics: input.doneTopics,
          state: trainingCellState(input.trainingDone >= input.trainingTotal, year, args.today),
        },
        cpe: input.isAdministrator ? cpeState(input.coreHours, input.cpeHours, year, args.today) : null,
      };
    }));
    rows.sort((a, b) => a.name.localeCompare(b.name));
    return { locationId, year, canEdit: true, secureRequired, rows };
  },
});

/** One employee's readiness record, checklist and 1:1 sessions. */
export const detail = query({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user?.role || user.isActive === false) return null;
    if (!(await canManageReadiness(ctx, user))) return null;
    const staff = await ctx.db.get("users", args.userId);
    if (!staff || (!isCorporate(user) && staff.locationId !== user.locationId)) return null;
    const [readiness, sessions] = await Promise.all([
      ctx.db.query("staff_readiness").withIndex("by_user", (q) => q.eq("userId", staff._id)).unique(),
      ctx.db.query("staff_one_on_one_sessions").withIndex("by_user_and_date", (q) => q.eq("userId", staff._id)).order("desc").take(100),
    ]);
    return { staff: { id: staff._id, name: staffLabel(staff), role: staff.role ?? null, hireDate: staff.hireDate ?? null }, readiness, sessions };
  },
});

/** DACS status of one employee on a date, so the scheduler can warn before saving. Admin scheduling only. */
export const dacsCheck = query({
  args: { userId: v.id("users"), date: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || (user.role !== "admin" && !isCorporate(user)) || !isValidDate(args.date)) return null;
    const found = await dacsFor(ctx, args.userId, args.date);
    if (!found || (!isCorporate(user) && found.user.locationId !== user.locationId)) return null;
    return { name: staffLabel(found.user), status: found.dacs.status, canWorkSolo: found.dacs.status === "cleared" };
  },
});

/** Shifts with no active CPR-certified staff on duty, for one community (up to two weeks). */
export const cprCoverageCheck = query({
  args: { locationId: v.optional(v.id("locations")), from: v.string(), days: v.number() },
  handler: async (ctx, args): Promise<CprCoverage | null> => {
    const user = await getCurrentUser(ctx);
    if (!user?.role || user.isActive === false || !isValidDate(args.from)) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return null;
    return cprCoverage(ctx, locationId, args.from, Math.max(1, Math.min(14, Math.round(args.days))));
  },
});

// ─── Credentials ──────────────────────────────────────────────────────────────

const optDay = v.optional(v.string());

export const saveCredentials = mutation({
  args: {
    userId: v.id("users"),
    dacs: v.optional(v.object({ status: dacsStatusValidator, number: v.optional(v.string()), clearedOn: optDay, expiresOn: optDay })),
    tb: v.optional(v.object({
      method: v.optional(tbMethodValidator), baselineDate: optDay, baselineResult: v.optional(tbResultValidator),
      knownPositive: v.boolean(), annualScreenDate: optDay,
    })),
    lifeSafety: v.optional(v.object({ cprExpiresOn: optDay, firstAidExpiresOn: optDay, heimlichExpiresOn: optDay })),
    flags: v.optional(v.object({ directCare: v.optional(v.boolean()), cnaExempt: v.optional(v.boolean()) })),
  },
  handler: async (ctx, args) => {
    const { user, staff } = await requireManager(ctx, args.userId);
    const fields: Partial<Doc<"staff_readiness">> = {};
    if (args.dacs) {
      const problem = dacsProblem(args.dacs);
      if (problem) return fail("BAD_REQUEST", problem);
      Object.assign(fields, {
        dacsStatus: args.dacs.status, dacsNumber: args.dacs.number?.trim() || undefined,
        dacsClearedOn: args.dacs.clearedOn || undefined, dacsExpiresOn: args.dacs.expiresOn || undefined,
      });
    }
    if (args.tb) {
      for (const d of [args.tb.baselineDate, args.tb.annualScreenDate]) if (d && !isDay(d)) return fail("BAD_REQUEST", "Pick valid TB dates");
      if (args.tb.baselineResult && !args.tb.baselineDate) return fail("BAD_REQUEST", "Enter the baseline test date with its result");
      Object.assign(fields, {
        tbMethod: args.tb.method, tbBaselineDate: args.tb.baselineDate || undefined, tbBaselineResult: args.tb.baselineResult,
        tbKnownPositive: args.tb.knownPositive, tbAnnualScreenDate: args.tb.annualScreenDate || undefined,
      });
    }
    if (args.lifeSafety) {
      const ls = args.lifeSafety;
      for (const d of [ls.cprExpiresOn, ls.firstAidExpiresOn, ls.heimlichExpiresOn]) if (d && !isDay(d)) return fail("BAD_REQUEST", "Pick valid expiration dates");
      Object.assign(fields, {
        cprExpiresOn: ls.cprExpiresOn || undefined, firstAidExpiresOn: ls.firstAidExpiresOn || undefined, heimlichExpiresOn: ls.heimlichExpiresOn || undefined,
      });
    }
    if (args.flags) Object.assign(fields, { directCare: args.flags.directCare, cnaExempt: args.flags.cnaExempt });
    if (Object.keys(fields).length === 0) return fail("BAD_REQUEST", "Nothing to save");

    const before = await upsertRow(ctx, staff, user, fields);
    const diff = before ? diffFields(before, fields) : { before: {}, after: fields };
    if (diff) {
      await logAction(ctx, {
        action: "staff_readiness.update", resourceType: "user", resourceId: staff._id, resourceLabel: staffLabel(staff),
        description: `${user.name ?? "Staff"} updated readiness for ${staffLabel(staff)}: ${Object.keys(diff.after).join(", ")}`,
        before: diff.before, after: diff.after,
      });
    }
    return null;
  },
});

// ─── 30-day orientation checklist ─────────────────────────────────────────────

export const setOrientationItem = mutation({
  args: { userId: v.id("users"), topic: orientationTopicValidator, completedOn: v.union(v.string(), v.null()) },
  handler: async (ctx, args) => {
    const { user, staff } = await requireManager(ctx, args.userId);
    if (args.completedOn !== null && !isDay(args.completedOn)) return fail("BAD_REQUEST", "Pick a valid completion date");
    const row = await readinessRow(ctx, staff);
    if (row?.orientationSignedOn) return fail("CONFLICT", "Orientation is already signed off. Undo the sign-off to change it.");
    const items = { ...(row?.orientationItems ?? {}) };
    if (args.completedOn === null) delete items[args.topic];
    else items[args.topic] = { completedOn: args.completedOn, byName: user.name ?? "Staff", byId: user._id };
    await upsertRow(ctx, staff, user, { orientationItems: items });
    const label = ORIENTATION_TOPICS.find((t) => t.key === args.topic)?.label ?? args.topic;
    await logAction(ctx, {
      action: "orientation.item", resourceType: "user", resourceId: staff._id, resourceLabel: staffLabel(staff),
      description: args.completedOn ? `Marked "${label}" complete on ${args.completedOn} for ${staffLabel(staff)}` : `Cleared "${label}" for ${staffLabel(staff)}`,
    });
    return null;
  },
});

/** Supervisor sign-off once every required topic is done. Nobody signs off their own orientation. */
export const signOffOrientation = mutation({
  args: { userId: v.id("users"), today: v.string(), undo: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const { user, staff } = await requireManager(ctx, args.userId);
    if (staff._id === user._id) return fail("FORBIDDEN", "A supervisor other than you must sign off your orientation");
    const row = await readinessRow(ctx, staff);
    if (args.undo) {
      if (!row?.orientationSignedOn) return null;
      await upsertRow(ctx, staff, user, { orientationSignedOn: undefined, orientationSignedById: undefined, orientationSignedByName: undefined });
      await logAction(ctx, {
        action: "orientation.signoff_undo", resourceType: "user", resourceId: staff._id, resourceLabel: staffLabel(staff),
        description: `${user.name ?? "Staff"} undid the orientation sign-off for ${staffLabel(staff)}`,
      });
      return null;
    }
    if (!isDay(args.today)) return fail("BAD_REQUEST", "Invalid date");
    const problem = signOffProblem({ items: row?.orientationItems ?? {} });
    if (problem) return fail("BAD_REQUEST", problem);
    await upsertRow(ctx, staff, user, { orientationSignedOn: args.today, orientationSignedById: user._id, orientationSignedByName: user.name ?? "Supervisor" });
    await logAction(ctx, {
      action: "orientation.signoff", resourceType: "user", resourceId: staff._id, resourceLabel: staffLabel(staff),
      description: `${user.name ?? "Supervisor"} signed off the 30-day orientation for ${staffLabel(staff)}`,
    });
    return null;
  },
});

// ─── 16-hour 1:1 training sessions ────────────────────────────────────────────

export const logSession = mutation({
  args: {
    userId: v.id("users"), date: v.string(), hours: v.number(), topic: v.string(), trainerName: v.string(),
    trainerId: v.optional(v.id("users")), secureUnit: v.boolean(), today: v.string(),
  },
  handler: async (ctx, args) => {
    const { user, staff } = await requireManager(ctx, args.userId);
    const problem = sessionProblem(args, args.today);
    if (problem) return fail("BAD_REQUEST", problem);
    const id = await ctx.db.insert("staff_one_on_one_sessions", {
      userId: staff._id, locationId: staff.locationId, date: args.date, hours: args.hours, topic: args.topic.trim(),
      trainerName: args.trainerName.trim(), trainerId: args.trainerId, secureUnit: args.secureUnit,
      recordedBy: user._id, recordedAt: new Date().toISOString(),
    });
    await logAction(ctx, {
      action: "one_on_one.log", resourceType: "user", resourceId: staff._id, resourceLabel: staffLabel(staff),
      description: `${args.trainerName.trim()} trained ${staffLabel(staff)} 1:1 for ${args.hours} h${args.secureUnit ? " (secure unit)" : ""}: ${args.topic.trim()}`,
    });
    return id;
  },
});

export const removeSession = mutation({
  args: { sessionId: v.id("staff_one_on_one_sessions") },
  handler: async (ctx, args) => {
    const session = await ctx.db.get("staff_one_on_one_sessions", args.sessionId);
    if (!session) return null;
    const { staff } = await requireManager(ctx, session.userId);
    await ctx.db.delete("staff_one_on_one_sessions", session._id);
    await logAction(ctx, {
      action: "one_on_one.remove", resourceType: "user", resourceId: staff._id, resourceLabel: staffLabel(staff),
      description: `Removed a ${session.hours} h 1:1 session (${session.date}) for ${staffLabel(staff)}`,
      before: { date: session.date, hours: session.hours, topic: session.topic, trainer: session.trainerName },
    });
    return null;
  },
});

// ─── Annual training matrix ───────────────────────────────────────────────────

const ANNUAL_TOPICS = new Set<string>(UTAH_TRAINING_TOPICS.map((t) => t.key));

/** Mark one annual in-service topic complete (or not) for this year. */
export const setTrainingTopic = mutation({
  args: { userId: v.id("users"), topic: v.string(), completedOn: v.union(v.string(), v.null()) },
  handler: async (ctx, args) => {
    const { user, staff } = await requireManager(ctx, args.userId);
    if (!ANNUAL_TOPICS.has(args.topic)) return fail("BAD_REQUEST", "Unknown training topic");
    if (args.completedOn !== null && !isDay(args.completedOn)) return fail("BAD_REQUEST", "Pick a valid date");
    const year = Number((args.completedOn ?? new Date().toISOString()).slice(0, 4));
    const rows = await ctx.db.query("staff_training").withIndex("by_user_and_year", (q) => q.eq("userId", staff._id).eq("year", year)).take(100);
    const existing = rows.find((r) => r.topic === args.topic);
    const isComplete = args.completedOn !== null;
    if (existing) await ctx.db.patch("staff_training", existing._id, { isComplete, completedDate: args.completedOn ?? undefined, updatedBy: user._id });
    else if (isComplete) await ctx.db.insert("staff_training", { userId: staff._id, year, topic: args.topic, completedDate: args.completedOn ?? undefined, isComplete, updatedBy: user._id });
    const label = UTAH_TRAINING_TOPICS.find((t) => t.key === args.topic)?.label ?? args.topic;
    await logAction(ctx, {
      action: "training.matrix", resourceType: "user", resourceId: staff._id, resourceLabel: staffLabel(staff),
      description: `${isComplete ? "Completed" : "Reopened"} ${year} in-service "${label}" for ${staffLabel(staff)}`,
    });
    return null;
  },
});

/** Administrator continuing education hours (4 h core competency + 6 h CPE each year). */
export const logCpeHours = mutation({
  args: { userId: v.id("users"), kind: v.union(v.literal("core"), v.literal("cpe")), hours: v.number(), date: v.string(), course: v.string() },
  handler: async (ctx, args) => {
    const { user, staff } = await requireManager(ctx, args.userId);
    if (staff.role !== "admin") return fail("BAD_REQUEST", "CPE hours are tracked for administrators");
    if (!isDay(args.date)) return fail("BAD_REQUEST", "Pick a valid date");
    if (!Number.isFinite(args.hours) || args.hours <= 0 || args.hours > 40) return fail("BAD_REQUEST", "Hours must be between 0 and 40");
    if (!args.course.trim() || args.course.length > 200) return fail("BAD_REQUEST", "Name the course (under 200 characters)");
    await ctx.db.insert("staff_training", {
      userId: staff._id, year: Number(args.date.slice(0, 4)), topic: CPE_TOPICS[args.kind], completedDate: args.date,
      hoursCompleted: args.hours, notes: args.course.trim(), isComplete: true, updatedBy: user._id,
    });
    await logAction(ctx, {
      action: "training.cpe", resourceType: "user", resourceId: staff._id, resourceLabel: staffLabel(staff),
      description: `Logged ${args.hours} h ${args.kind === "core" ? "core competency" : "CPE"} for ${staffLabel(staff)}: ${args.course.trim()}`,
    });
    return null;
  },
});
