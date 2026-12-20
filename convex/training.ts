import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, isCorporate, defaultLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import {
  CORE_COMPETENCIES, INSERVICE_TOPICS, KIND_LABELS, ONLINE_METHOD, ORIENTATION_ITEMS, evaluateStaff, needsAttention,
  type Evidence, type ReqStatus, type StaffEvaluation, type TrainingKind,
} from "./trainingLogic.ts";

import { can } from "./permissionGuard.ts";
const MAX_STAFF = 500;
const MAX_ENTRIES_PER_STAFF = 300;
const MAX_ATTENDEES = 200;

const kindV = v.union(v.literal("orientation"), v.literal("one_on_one"), v.literal("inservice"), v.literal("competency"), v.literal("admin_ce"));
const fail = (code: string, message: string) => new ConvexError({ code, message });

async function requireUser(ctx: QueryCtx | MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) throw fail("UNAUTHENTICATED", "Not authenticated");
  return user;
}

async function requireManager(ctx: QueryCtx | MutationCtx) {
  const user = await requireUser(ctx);
  if (!(await can(ctx, user, "training", "manage"))) throw fail("FORBIDDEN", "Only managers can manage training records");
  return user;
}

const canSeeStaff = async (ctx: QueryCtx | MutationCtx, viewer: Doc<"users">, staff: Doc<"users">) =>
  viewer._id === staff._id || ((isCorporate(viewer) || staff.locationId === viewer.locationId) && (await can(ctx, viewer, "training", "manage")));

function resolveLocation(user: Doc<"users">, locationId: Id<"locations"> | undefined) {
  return isCorporate(user) ? locationId ?? defaultLocation(user) ?? null : user.locationId ?? null;
}

export type TrainingEntry = {
  id: string;
  attendeeId: Id<"training_attendees"> | null;   // null for older checklist records
  kind: TrainingKind;
  date: string;
  title: string;
  hours: number | null;
  trainerName: string | null;
  employeeSignature: string | null;
  employeeSignedAt: string | null;
  supervisorName: string | null;
  supervisorSignedAt: string | null;
  legacy: boolean;
};

/** Everything that counts toward one person's requirements, newest first. */
async function staffEvidence(ctx: QueryCtx, userId: Id<"users">) {
  const [attendees, legacyTraining, legacyOrientation, healthEval, tbCerts] = await Promise.all([
    ctx.db.query("training_attendees").withIndex("by_user_and_date", (q) => q.eq("userId", userId)).order("desc").take(MAX_ENTRIES_PER_STAFF),
    ctx.db.query("staff_training").withIndex("by_user", (q) => q.eq("userId", userId)).take(MAX_ENTRIES_PER_STAFF),
    ctx.db.query("staff_orientation").withIndex("by_user", (q) => q.eq("userId", userId)).first(),
    ctx.db.query("employee_health_evals").withIndex("by_user", (q) => q.eq("userId", userId)).order("desc").first(),
    ctx.db.query("staff_certifications").withIndex("by_user_and_type", (q) => q.eq("userId", userId).eq("type", "tb_test")).take(20),
  ]);
  const sessions = new Map(
    (await Promise.all([...new Set(attendees.map((a) => a.sessionId))].map((id) => ctx.db.get(id))))
      .flatMap((s) => (s ? [[s._id, s] as const] : [])),
  );

  const evidence: Evidence[] = [];
  const entries: TrainingEntry[] = [];
  for (const a of attendees) {
    const s = sessions.get(a.sessionId);
    if (!s) continue;
    evidence.push({ kind: s.kind, date: s.date, hours: s.hours, topics: s.topics, competencies: s.competencies, orientationItems: s.orientationItems, online: s.method === ONLINE_METHOD });
    entries.push({
      id: a._id, attendeeId: a._id, kind: s.kind, date: s.date, title: s.title, hours: s.hours ?? null, trainerName: s.trainerName,
      employeeSignature: a.employeeSignature ?? null, employeeSignedAt: a.employeeSignedAt ?? null,
      supervisorName: a.supervisorName ?? null, supervisorSignedAt: a.supervisorSignedAt ?? null, legacy: false,
    });
  }
  // Records from the earlier compliance checklist still count
  for (const t of legacyTraining) {
    if (!t.isComplete || !t.completedDate) continue;
    const label = INSERVICE_TOPICS.find((x) => x.key === t.topic)?.label ?? t.topic;
    evidence.push({ kind: "inservice", date: t.completedDate, hours: t.hoursCompleted, topics: [t.topic], competencies: [], orientationItems: [] });
    entries.push({
      id: t._id, attendeeId: null, kind: "inservice", date: t.completedDate, title: label, hours: t.hoursCompleted ?? null, trainerName: t.trainerName ?? null,
      employeeSignature: null, employeeSignedAt: null, supervisorName: null, supervisorSignedAt: null, legacy: true,
    });
  }
  if (legacyOrientation?.orientationCompletedDate) {
    const d = legacyOrientation.orientationCompletedDate;
    evidence.push({ kind: "orientation", date: d, topics: [], competencies: [], orientationItems: ORIENTATION_ITEMS.map((i) => i.key) });
    entries.push({
      id: `${legacyOrientation._id}-o`, attendeeId: null, kind: "orientation", date: d, title: "Facility orientation", hours: null, trainerName: null,
      employeeSignature: null, employeeSignedAt: null, supervisorName: null, supervisorSignedAt: null, legacy: true,
    });
  }
  if (legacyOrientation?.coreTrainingHoursCompleted && legacyOrientation.coreTrainingCompletedDate) {
    evidence.push({ kind: "one_on_one", date: legacyOrientation.coreTrainingCompletedDate, hours: legacyOrientation.coreTrainingHoursCompleted, topics: [], competencies: [], orientationItems: [] });
  }
  entries.sort((a, b) => b.date.localeCompare(a.date));
  // Earliest TB test on or after hire is what the 2-week rule checks; any date is fine for display
  const tbTestDate = tbCerts.map((c) => c.issuedDate).filter((d): d is string => !!d).sort()[0] ?? null;
  return { evidence, entries, healthEval, tb: { tbTestDate, tbPositive: !!healthEval?.tbPositiveDate } };
}

const hireDateOf = (u: Doc<"users">, legacy?: string) => u.hireDate?.slice(0, 10) ?? legacy ?? null;

export type BoardRow = {
  userId: Id<"users">;
  name: string;
  role: string | null;
  title: string | null;
  hireDate: string | null;
  status: ReqStatus;
  evaluation: StaffEvaluation;
  unsigned: number;
};

export const board = query({
  args: { locationId: v.optional(v.id("locations")), today: v.string() },
  handler: async (ctx, args): Promise<{ locationId: Id<"locations"> | null; rows: BoardRow[] } | null> => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "training", "manage"))) return null;
    const locationId = resolveLocation(user, args.locationId);
    if (!locationId) return { locationId: null, rows: [] };
    const staff = (await ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(MAX_STAFF))
      .filter((u) => u.isActive !== false && u.name);
    const rows = await Promise.all(staff.map(async (s): Promise<BoardRow> => {
      const { evidence, entries, healthEval, tb } = await staffEvidence(ctx, s._id);
      const legacy = await ctx.db.query("staff_orientation").withIndex("by_user", (q) => q.eq("userId", s._id)).first();
      const hireDate = hireDateOf(s, legacy?.hireDate);
      const evaluation = evaluateStaff({ role: s.role ?? null, hireDate, today: args.today, evidence, hasHealthEval: !!healthEval, ...tb });
      return {
        userId: s._id, name: s.name ?? "Staff", role: s.role ?? null, title: s.title ?? null, hireDate,
        status: evaluation.status, evaluation,
        unsigned: entries.filter((e) => !e.legacy && (!e.employeeSignedAt || !e.supervisorSignedAt)).length,
      };
    }));
    rows.sort((a, b) => Number(needsAttention(b.status)) - Number(needsAttention(a.status)) || a.name.localeCompare(b.name));
    return { locationId, rows };
  },
});

export const staffRecord = query({
  args: { userId: v.id("users"), today: v.string() },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    if (!viewer) return null;
    const staff = await ctx.db.get(args.userId);
    if (!staff || !(await canSeeStaff(ctx, viewer, staff))) return null;
    const { evidence, entries, healthEval, tb } = await staffEvidence(ctx, staff._id);
    const legacy = await ctx.db.query("staff_orientation").withIndex("by_user", (q) => q.eq("userId", staff._id)).first();
    const hireDate = hireDateOf(staff, legacy?.hireDate);
    return {
      staff: { _id: staff._id, name: staff.name ?? "Staff", role: staff.role ?? null, title: staff.title ?? null, department: staff.department ?? null, hireDate },
      evaluation: evaluateStaff({ role: staff.role ?? null, hireDate, today: args.today, evidence, hasHealthEval: !!healthEval, ...tb }),
      entries,
      healthEval,
      isSelf: viewer._id === staff._id,
      canManage: viewer._id !== staff._id && (await can(ctx, viewer, "training", "manage")),
    };
  },
});

/** The signed-in staff member's own record, including sessions waiting for their signature. */
export const mine = query({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const { evidence, entries, healthEval, tb } = await staffEvidence(ctx, user._id);
    const legacy = await ctx.db.query("staff_orientation").withIndex("by_user", (q) => q.eq("userId", user._id)).first();
    return {
      userId: user._id,
      evaluation: evaluateStaff({ role: user.role ?? null, hireDate: hireDateOf(user, legacy?.hireDate), today: args.today, evidence, hasHealthEval: !!healthEval, ...tb }),
      toSign: entries.filter((e) => !e.legacy && !e.employeeSignedAt),
    };
  },
});

export type SessionRow = Doc<"training_sessions"> & { attendees: number; employeeSigned: number; supervisorSigned: number };

export const sessions = query({
  args: { locationId: v.optional(v.id("locations")), from: v.string() },
  handler: async (ctx, args): Promise<SessionRow[] | null> => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "training", "manage"))) return null;
    const locationId = resolveLocation(user, args.locationId);
    if (!locationId) return [];
    const list = await ctx.db.query("training_sessions")
      .withIndex("by_location_and_date", (q) => q.eq("locationId", locationId).gte("date", args.from))
      .order("desc").take(100);
    return Promise.all(list.map(async (s) => {
      const att = await ctx.db.query("training_attendees").withIndex("by_session", (q) => q.eq("sessionId", s._id)).take(MAX_ATTENDEES);
      return { ...s, attendees: att.length, employeeSigned: att.filter((a) => a.employeeSignedAt).length, supervisorSigned: att.filter((a) => a.supervisorSignedAt).length };
    }));
  },
});

export const sessionDetail = query({
  args: { sessionId: v.id("training_sessions") },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "training", "manage"))) return null;
    const session = await ctx.db.get(args.sessionId);
    if (!session || (!isCorporate(user) && session.locationId !== user.locationId)) return null;
    const att = await ctx.db.query("training_attendees").withIndex("by_session", (q) => q.eq("sessionId", session._id)).take(MAX_ATTENDEES);
    const people = await Promise.all(att.map((a) => ctx.db.get(a.userId)));
    return {
      session,
      sheetUrl: session.storageId ? await ctx.storage.getUrl(session.storageId) : null,
      attendees: att.map((a, i) => ({ ...a, name: people[i]?.name ?? "Staff" })).sort((a, b) => a.name.localeCompare(b.name)),
      selfId: user._id,
    };
  },
});

// ── Mutations ────────────────────────────────────────────────────────────────

const validKeys = (keys: string[], list: readonly { key: string }[]) => keys.filter((k) => list.some((x) => x.key === k));

export type SessionInput = {
  kind: TrainingKind;
  date: string;
  title: string;
  hours?: number;
  topics: string[];
  competencies: string[];
  orientationItems: string[];
  trainerName: string;
  method?: string;
  notes?: string;
  attendeeIds: Id<"users">[];
  supervisorSign: boolean;
  // The scanned sign-in sheet or certificate, kept with the record
  storageId?: Id<"_storage">;
  fileName?: string;
};

/** Validates and saves one training session with a line for each attendee. Used by typed and scanned entry. */
export async function recordSession(ctx: MutationCtx, user: Doc<"users">, locationId: Id<"locations">, args: SessionInput) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(args.date)) throw fail("BAD_REQUEST", "Enter a valid date");
  if (!args.title.trim()) throw fail("BAD_REQUEST", "Describe the training activity");
  if (!args.trainerName.trim()) throw fail("BAD_REQUEST", "Add who led the training");
  if (args.hours !== undefined && (!(args.hours > 0) || args.hours > 40)) throw fail("BAD_REQUEST", "Hours must be between 0 and 40");
  const ids = [...new Set(args.attendeeIds)];
  if (ids.length === 0) throw fail("BAD_REQUEST", "Add at least one attendee");
  if (ids.length > MAX_ATTENDEES) throw fail("BAD_REQUEST", `Up to ${MAX_ATTENDEES} attendees per session`);
  if ((args.kind === "one_on_one" || args.kind === "admin_ce") && !args.hours) throw fail("BAD_REQUEST", `${KIND_LABELS[args.kind]} needs the number of hours`);

  const topics = args.kind === "inservice" ? validKeys(args.topics, INSERVICE_TOPICS) : [];
  const competencies = args.kind === "competency" ? validKeys(args.competencies, CORE_COMPETENCIES) : [];
  const orientationItems = args.kind === "orientation" ? validKeys(args.orientationItems, ORIENTATION_ITEMS) : [];
  if (args.kind === "inservice" && topics.length === 0) throw fail("BAD_REQUEST", "Pick at least one in-service subject");
  if (args.kind === "competency" && competencies.length === 0) throw fail("BAD_REQUEST", "Pick at least one core competency");
  if (args.kind === "orientation" && orientationItems.length === 0) throw fail("BAD_REQUEST", "Pick at least one orientation topic");

  const staff = await Promise.all(ids.map((id) => ctx.db.get(id)));
  for (const s of staff) {
    if (!s) throw fail("NOT_FOUND", "An attendee wasn't found");
    if (s.locationId !== locationId) throw fail("BAD_REQUEST", `${s.name ?? "A staff member"} works at another community`);
  }

  const sessionId = await ctx.db.insert("training_sessions", {
    locationId, kind: args.kind, date: args.date, title: args.title.trim(), hours: args.hours,
    topics, competencies, orientationItems, trainerName: args.trainerName.trim(),
    method: args.method?.trim() || undefined, notes: args.notes?.trim() || undefined, createdBy: user._id,
    ...(args.storageId ? { storageId: args.storageId, fileName: args.fileName } : {}),
  });
  const now = new Date().toISOString();
  for (const id of ids) {
    // A supervisor can't sign their own training
    const sign = args.supervisorSign && id !== user._id;
    await ctx.db.insert("training_attendees", {
      sessionId, userId: id, locationId, kind: args.kind, date: args.date,
      ...(sign ? { supervisorSignedAt: now, supervisorId: user._id, supervisorName: user.name ?? "Supervisor" } : {}),
    });
  }
  await logAction(ctx, {
    action: "training.create", resourceType: "training", resourceId: sessionId, resourceLabel: args.title,
    description: `Recorded ${KIND_LABELS[args.kind].toLowerCase()} "${args.title}" on ${args.date} for ${ids.length} staff${args.storageId ? " from a scanned sheet" : ""}`,
    after: { kind: args.kind, date: args.date, hours: args.hours ?? null, attendees: ids.length },
  });
  return { sessionId, attendees: ids.length };
}

export const createSession = mutation({
  args: {
    locationId: v.optional(v.id("locations")),
    kind: kindV,
    date: v.string(),
    title: v.string(),
    hours: v.optional(v.number()),
    topics: v.array(v.string()),
    competencies: v.array(v.string()),
    orientationItems: v.array(v.string()),
    trainerName: v.string(),
    method: v.optional(v.string()),
    notes: v.optional(v.string()),
    attendeeIds: v.array(v.id("users")),
    supervisorSign: v.boolean(),
  },
  handler: async (ctx, args) => {
    const user = await requireManager(ctx);
    const locationId = resolveLocation(user, args.locationId);
    if (!locationId) throw fail("BAD_REQUEST", "Pick a community");
    const { sessionId } = await recordSession(ctx, user, locationId, {
      kind: args.kind, date: args.date, title: args.title, hours: args.hours, topics: args.topics, competencies: args.competencies,
      orientationItems: args.orientationItems, trainerName: args.trainerName, method: args.method, notes: args.notes,
      attendeeIds: args.attendeeIds, supervisorSign: args.supervisorSign,
    });
    return sessionId;
  },
});

async function requireSessionAccess(ctx: MutationCtx, user: Doc<"users">, sessionId: Id<"training_sessions">) {
  const session = await ctx.db.get(sessionId);
  if (!session) throw fail("NOT_FOUND", "Training session not found");
  if (!isCorporate(user) && session.locationId !== user.locationId) throw fail("FORBIDDEN", "That session is at another community");
  return session;
}

export const deleteSession = mutation({
  args: { sessionId: v.id("training_sessions"), reason: v.string() },
  handler: async (ctx, args) => {
    const user = await requireManager(ctx);
    if (!args.reason.trim()) throw fail("BAD_REQUEST", "Add a reason for removing this record");
    const session = await requireSessionAccess(ctx, user, args.sessionId);
    const att = await ctx.db.query("training_attendees").withIndex("by_session", (q) => q.eq("sessionId", session._id)).take(MAX_ATTENDEES);
    for (const a of att) await ctx.db.delete(a._id);
    await ctx.db.delete(session._id);
    if (session.storageId) await ctx.storage.delete(session.storageId);
    await logAction(ctx, {
      action: "training.delete", resourceType: "training", resourceId: session._id, resourceLabel: session.title,
      description: `Removed training "${session.title}" (${session.date}): ${args.reason.trim()}`,
      before: { kind: session.kind, date: session.date, attendees: att.length },
    });
  },
});

export const removeAttendee = mutation({
  args: { attendeeId: v.id("training_attendees") },
  handler: async (ctx, args) => {
    const user = await requireManager(ctx);
    const a = await ctx.db.get(args.attendeeId);
    if (!a) throw fail("NOT_FOUND", "Attendee not found");
    const session = await requireSessionAccess(ctx, user, a.sessionId);
    const staff = await ctx.db.get(a.userId);
    await ctx.db.delete(a._id);
    await logAction(ctx, {
      action: "training.remove_attendee", resourceType: "training", resourceId: session._id, resourceLabel: session.title,
      description: `Removed ${staff?.name ?? "staff"} from "${session.title}"`,
    });
  },
});

/** Employees sign their own line with their typed full name. */
export const signAsEmployee = mutation({
  args: { attendeeIds: v.array(v.id("training_attendees")), signature: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const signature = args.signature.trim();
    if (signature.length < 3) throw fail("BAD_REQUEST", "Type your full name to sign");
    const now = new Date().toISOString();
    let signed = 0;
    for (const id of args.attendeeIds.slice(0, MAX_ATTENDEES)) {
      const a = await ctx.db.get(id);
      if (!a || a.userId !== user._id) throw fail("FORBIDDEN", "You can only sign your own training");
      if (a.employeeSignedAt) continue;
      await ctx.db.patch(a._id, { employeeSignedAt: now, employeeSignature: signature });
      signed++;
    }
    if (signed > 0) {
      await logAction(ctx, {
        action: "training.employee_sign", resourceType: "training", resourceLabel: user.name ?? "Staff",
        description: `${user.name ?? "Staff"} signed ${signed} training record${signed === 1 ? "" : "s"}`,
      });
    }
    return { signed };
  },
});

export const signAsSupervisor = mutation({
  args: { attendeeIds: v.array(v.id("training_attendees")) },
  handler: async (ctx, args) => {
    const user = await requireManager(ctx);
    const now = new Date().toISOString();
    let signed = 0;
    for (const id of args.attendeeIds.slice(0, MAX_ATTENDEES)) {
      const a = await ctx.db.get(id);
      if (!a) continue;
      if (!isCorporate(user) && a.locationId !== user.locationId) throw fail("FORBIDDEN", "That record is at another community");
      if (a.userId === user._id || a.supervisorSignedAt) continue;
      await ctx.db.patch(a._id, { supervisorSignedAt: now, supervisorId: user._id, supervisorName: user.name ?? "Supervisor" });
      signed++;
    }
    if (signed > 0) {
      await logAction(ctx, {
        action: "training.supervisor_sign", resourceType: "training", resourceLabel: user.name ?? "Supervisor",
        description: `${user.name ?? "Supervisor"} signed off ${signed} training record${signed === 1 ? "" : "s"}`,
      });
    }
    return { signed };
  },
});

export const saveHealthEval = mutation({
  args: {
    userId: v.id("users"),
    completedDate: v.string(),
    allergies: v.array(v.string()),
    immunizations: v.array(v.object({ disease: v.string(), hadDisease: v.boolean(), vaccinated: v.boolean(), date: v.optional(v.string()) })),
    tbPositiveDate: v.optional(v.string()),
    chestXrayDate: v.optional(v.string()),
    chestXrayResult: v.optional(v.string()),
    restrictions: v.optional(v.string()),
    fitForDuty: v.boolean(),
    employeeSignature: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const staff = await ctx.db.get(args.userId);
    if (!staff || !(await canSeeStaff(ctx, user, staff))) throw fail("FORBIDDEN", "You can't update this staff member's health record");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.completedDate)) throw fail("BAD_REQUEST", "Enter the date completed");
    if (args.employeeSignature.trim().length < 3) throw fail("BAD_REQUEST", "The employee must type their full name to sign");
    if (args.immunizations.length > 20 || args.allergies.length > 20) throw fail("BAD_REQUEST", "Too many entries");
    const existing = await ctx.db.query("employee_health_evals").withIndex("by_user", (q) => q.eq("userId", staff._id)).first();
    const fields = {
      ...args,
      employeeSignature: args.employeeSignature.trim(),
      restrictions: args.restrictions?.trim() || undefined,
      chestXrayResult: args.chestXrayResult?.trim() || undefined,
      recordedBy: user._id,
    };
    if (existing) await ctx.db.patch(existing._id, fields);
    else await ctx.db.insert("employee_health_evals", fields);
    // Health details stay out of the audit log; only that it changed
    await logAction(ctx, {
      action: existing ? "health_eval.update" : "health_eval.create", resourceType: "user", resourceId: staff._id, resourceLabel: staff.name ?? "Staff",
      description: `${existing ? "Updated" : "Recorded"} employee health evaluation for ${staff.name ?? "staff"}`,
    });
  },
});
