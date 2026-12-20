import { stableToken } from "./authIdentity";
import { internalMutation, internalQuery } from "./_generated/server";
import { query, mutation } from "./residentServer";
import { v, ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { residentClinicalStatus } from "./clinicalReviews.ts";
import { COSIGN_HOURS, medReviewDue } from "./medOversightLogic.ts";
import { staleFamilyThreadCount, staleFamilyThreads } from "./unreadCounts.ts";

type UserId = Id<"users">;

async function getUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
    .unique();
}

// What each person has already been sent today, loaded once per person per run
type SentToday = Map<UserId, Promise<Set<string>>>;

// Helper: send a notification to a user, skipping it if the same alert already went out today
async function sendAlert(
  ctx: MutationCtx,
  sent: SentToday,
  userId: UserId,
  type: string,
  title: string,
  body: string,
  leadId?: Id<"leads">,
) {
  const today = new Date().toISOString().slice(0, 10);
  const fullBody = `[${today}]${type}:${title} ${body}`;
  if (!sent.has(userId)) {
    // Only today's notifications for this person are checked, never their whole history
    const todayStartMs = new Date(today + "T00:00:00Z").getTime();
    sent.set(userId, ctx.db
      .query("notifications")
      .withIndex("by_user", (q) => q.eq("userId", userId).gte("_creationTime", todayStartMs))
      .take(1000)
      .then((rows) => new Set(rows.map((n) => n.body))));
  }
  const bodies = await sent.get(userId)!;
  if (bodies.has(fullBody)) return;
  bodies.add(fullBody);

  await ctx.db.insert("notifications", {
    userId,
    type,
    title,
    body: fullBody,
    leadId,
    readAt: undefined,
  });
}

// Open tasks only (todo + in progress), so finished history is never read
async function countOverdueTasks(ctx: QueryCtx, today: string): Promise<number> {
  const lists = await Promise.all(
    (["todo", "in_progress"] as const).map((status) =>
      ctx.db.query("tasks").withIndex("by_status", (q) => q.eq("status", status)).collect(),
    ),
  );
  return lists.flat().filter((t) => t.dueDate && t.dueDate < today).length;
}

async function countPendingSigns(ctx: QueryCtx): Promise<number> {
  const pending = await ctx.db.query("sign_requests").withIndex("by_status", (q) => q.eq("status", "pending")).take(1000);
  return pending.length;
}

// ─── Internal: Run Daily Alerts ──────────────────────────────────────────────

export const runDailyAlerts = internalMutation({
  args: {},
  handler: async (ctx): Promise<void> => {
    const today = new Date().toISOString().slice(0, 10);
    const todayMs = Date.now();

    const allUsers = await ctx.db.query("users").collect();
    const adminUsers = allUsers.filter((u) => u.role === "admin" && u.isActive !== false);
    const sent: SentToday = new Map();

    // Helper: get prefs for a user (with sensible defaults), read once per person per run
    const prefsCache = new Map<UserId, ReturnType<typeof loadPrefs>>();
    const loadPrefs = async (userId: UserId) => {
      const p = await ctx.db
        .query("notification_preferences")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .unique();
      return {
        overdueTaskAlerts: p?.overdueTaskAlerts ?? true,
        moveInAlerts: p?.moveInAlerts ?? true,
        eSignAlerts: p?.eSignAlerts ?? true,
        documentAlerts: p?.documentAlerts ?? true,
        workOrderOverdueAlerts: p?.workOrderOverdueAlerts ?? true,
        familyMessageAlerts: p?.familyMessageAlerts ?? true,
        incidentAlerts: p?.incidentAlerts ?? true,
        medPassAlerts: p?.medPassAlerts ?? false,
        timeOffAlerts: p?.timeOffAlerts ?? true,
        carePlanReviewAlerts: p?.carePlanReviewAlerts ?? true,
        clinicalReviewAlerts: p?.clinicalReviewAlerts ?? true,
      };
    };
    const getPrefs = (userId: UserId) => {
      if (!prefsCache.has(userId)) prefsCache.set(userId, loadPrefs(userId));
      return prefsCache.get(userId)!;
    };

    // 1. Overdue tasks – notify assigned user and all admins
    const openTaskLists = await Promise.all(
      (["todo", "in_progress"] as const).map((status) =>
        ctx.db.query("tasks").withIndex("by_status", (q) => q.eq("status", status)).collect(),
      ),
    );
    const overdueFiltered = openTaskLists.flat().filter((t) => t.dueDate && t.dueDate < today);

    for (const task of overdueFiltered) {
      const daysOverdue = Math.floor((todayMs - new Date(task.dueDate!).getTime()) / 86400000);
      const bodyMsg = `"${task.title}" is ${daysOverdue} day${daysOverdue !== 1 ? "s" : ""} overdue.`;

      if (task.assignedTo) {
        const prefs = await getPrefs(task.assignedTo);
        if (prefs.overdueTaskAlerts) {
          await sendAlert(ctx, sent, task.assignedTo, "task_overdue", "Overdue Task", bodyMsg, task.leadId);
        }
      }

      for (const admin of adminUsers) {
        const prefs = await getPrefs(admin._id);
        if (prefs.overdueTaskAlerts) {
          await sendAlert(ctx, sent, admin._id, "task_overdue", "Overdue Task", bodyMsg, task.leadId);
        }
      }
    }

    // 2. Upcoming move-ins (7 days and 1 day away)
    const in7 = new Date(todayMs + 7 * 86400000).toISOString().slice(0, 10);
    const in1 = new Date(todayMs + 1 * 86400000).toISOString().slice(0, 10);

    const approvedLeads = await ctx.db
      .query("leads")
      .withIndex("by_stage", (q) => q.eq("stage", "approved"))
      .collect();

    for (const lead of approvedLeads) {
      const moveInDate = (lead as { moveInDate?: string }).moveInDate;
      if (!moveInDate) continue;
      const name = `${lead.firstName} ${lead.lastName}`;

      if (moveInDate === in7) {
        for (const admin of adminUsers) {
          const prefs = await getPrefs(admin._id);
          if (prefs.moveInAlerts) {
            await sendAlert(ctx, sent, admin._id, "move_in_upcoming", "Move-In in 7 Days", `${name} is scheduled to move in on ${in7}.`, lead._id);
          }
        }
      }
      if (moveInDate === in1) {
        for (const admin of adminUsers) {
          const prefs = await getPrefs(admin._id);
          if (prefs.moveInAlerts) {
            await sendAlert(ctx, sent, admin._id, "move_in_upcoming", "Move-In Tomorrow!", `${name} is moving in tomorrow (${in1}). Ensure all preparations are complete.`, lead._id);
          }
        }
      }
    }

    // 3. Pending e-sign requests older than 7 days
    const sevenDaysAgo = new Date(todayMs - 7 * 86400000).toISOString();
    const pendingSignRequests = await ctx.db.query("sign_requests").withIndex("by_status", (q) => q.eq("status", "pending")).take(1000);
    const staleSigns = pendingSignRequests.filter((sr) => sr._creationTime < new Date(sevenDaysAgo).getTime());

    for (const sr of staleSigns) {
      const lead = await ctx.db.get(sr.leadId);
      if (!lead) continue;
      const name = `${lead.firstName} ${lead.lastName}`;
      for (const admin of adminUsers) {
        const prefs = await getPrefs(admin._id);
        if (prefs.eSignAlerts) {
          await sendAlert(ctx, sent, admin._id, "esign_pending", "E-Sign Request Awaiting", `"${sr.docLabel}" for ${name} has been pending for over 7 days.`, sr.leadId);
        }
      }
    }

    // 4. Residents with incomplete documents (current and approved residents only)
    const movedInLeads = await ctx.db.query("leads").withIndex("by_stage", (q) => q.eq("stage", "moved_in")).take(2000);
    const relevantLeads = [...approvedLeads, ...movedInLeads];

    for (const lead of relevantLeads) {
      const docs = await ctx.db
        .query("documents")
        .withIndex("by_lead", (q) => q.eq("leadId", lead._id))
        .take(200);

      const missingCount = docs.filter((d) => d.status === "not_started" || d.status === "sent").length;
      if (missingCount > 0) {
        const name = `${lead.firstName} ${lead.lastName}`;
        for (const admin of adminUsers) {
          const prefs = await getPrefs(admin._id);
          if (prefs.documentAlerts) {
            await sendAlert(ctx, sent, admin._id, "documents_incomplete", "Incomplete Documents", `${name} has ${missingCount} document${missingCount !== 1 ? "s" : ""} not yet completed.`, lead._id);
          }
        }
      }
    }

    // 5. Overdue work orders (open/in_progress past due date)
    const openOrders = await ctx.db
      .query("work_orders")
      .withIndex("by_status", (q) => q.eq("status", "open"))
      .collect();
    const inProgressOrders = await ctx.db
      .query("work_orders")
      .withIndex("by_status", (q) => q.eq("status", "in_progress"))
      .collect();
    const overdueOrders = [...openOrders, ...inProgressOrders].filter(
      (o) => o.dueDate && o.dueDate < today
    );

    for (const order of overdueOrders) {
      const daysOverdue = Math.floor((todayMs - new Date(order.dueDate!).getTime()) / 86400000);
      const label = order.residentName ? `for ${order.residentName}` : order.location ?? "facility";
      const bodyMsg = `Work order (${label}) is ${daysOverdue} day${daysOverdue !== 1 ? "s" : ""} past due.`;

      // Notify assignee
      if (order.assignedTo) {
        const prefs = await getPrefs(order.assignedTo);
        if (prefs.workOrderOverdueAlerts) {
          await sendAlert(ctx, sent, order.assignedTo, "work_order_overdue", "Work Order Overdue", bodyMsg, order.leadId);
        }
      }

      // Notify admins
      for (const admin of adminUsers) {
        const prefs = await getPrefs(admin._id);
        if (prefs.workOrderOverdueAlerts) {
          await sendAlert(ctx, sent, admin._id, "work_order_overdue", "Work Order Overdue", bodyMsg, order.leadId);
        }
      }
    }

    // 6. Family messages unread by staff > 24h (kept up to date as messages arrive and are read)
    const cutoff24h = todayMs - 24 * 3600000;
    const staleThreads = await staleFamilyThreads(ctx, cutoff24h);

    for (const { leadId } of staleThreads) {
      const lead = await ctx.db.get(leadId);
      if (!lead) continue;
      const name = `${lead.firstName} ${lead.lastName}`;

      for (const admin of adminUsers) {
        const prefs = await getPrefs(admin._id);
        if (prefs.familyMessageAlerts) {
          await sendAlert(ctx, sent, admin._id, "family_message_unread", "Family Message Needs Reply", `Family message from ${name}'s family has been unread for over 24 hours.`, lead._id);
        }
      }
    }

    // 7. New incidents filed today – alert all admins (newest first, so only recent ones are read)
    const todayStart = new Date(today + "T00:00:00Z").getTime();
    const recentIncidents = await ctx.db.query("incidents").order("desc").take(200);
    const newIncidents = recentIncidents.filter((i) => i._creationTime >= todayStart);

    for (const incident of newIncidents) {
      const lead = incident.leadId ? await ctx.db.get(incident.leadId) : null;
      const residentPart = incident.residentName ?? lead ? `${lead?.firstName} ${lead?.lastName}` : "facility";
      const bodyMsg = `New ${incident.incidentType} incident filed${residentPart ? ` — ${residentPart}` : ""}.`;

      for (const admin of adminUsers) {
        const prefs = await getPrefs(admin._id);
        if (prefs.incidentAlerts) {
          await sendAlert(ctx, sent, admin._id, "incident_filed", "Incident Report Filed", bodyMsg, incident.leadId);
        }
      }
    }

    // 8. Pending time-off requests > 48h unreviewed
    const cutoff48h = todayMs - 48 * 3600000;
    const pendingTimeOff = await ctx.db
      .query("time_off_requests")
      .withIndex("by_status", (q) => q.eq("status", "pending"))
      .collect();
    const staleTimeOff = pendingTimeOff.filter((r) => r._creationTime < cutoff48h);

    if (staleTimeOff.length > 0) {
      for (const admin of adminUsers) {
        const prefs = await getPrefs(admin._id);
        if (prefs.timeOffAlerts) {
          await sendAlert(ctx, sent, admin._id, "time_off_pending", "Time-Off Requests Pending", `${staleTimeOff.length} time-off request${staleTimeOff.length !== 1 ? "s have" : " has"} been awaiting review for over 48 hours.`);
        }
      }
    }

    // 9. Care plans due for review — notify admins and clinical staff
    const clinicalUsers = allUsers.filter(
      (u) => (u.role === "nursing" || u.role === "clinical") && u.isActive !== false,
    );
    // Active plans for current and approved residents only, read per resident
    const activePlans = await Promise.all(
      relevantLeads.map((l) =>
        ctx.db.query("care_plans").withIndex("by_lead_and_status", (q) => q.eq("leadId", l._id).eq("status", "active")).take(100),
      ),
    );
    const duePlans = activePlans.flat().filter((p) => p.reviewDate && p.reviewDate < today);

    const dueByLead = new Map<string, number>();
    for (const plan of duePlans) {
      dueByLead.set(plan.leadId, (dueByLead.get(plan.leadId) ?? 0) + 1);
    }

    for (const [leadId, count] of dueByLead) {
      const lead = await ctx.db.get(leadId as Id<"leads">);
      if (!lead) continue;
      const name = `${lead.firstName} ${lead.lastName}`;
      const bodyMsg = `${name} has ${count} care plan${count !== 1 ? "s" : ""} due for review.`;

      for (const recipient of [...adminUsers, ...clinicalUsers]) {
        const prefs = await getPrefs(recipient._id);
        if (prefs.carePlanReviewAlerts) {
          await sendAlert(ctx, sent, recipient._id, "care_plan_review_due", "Care Plan Review Due", bodyMsg, leadId as Id<"leads">);
        }
      }
    }

    // 10. Significant weight loss and overdue reassessments / service plans — admins and clinical staff
    const movedIn = movedInLeads;
    const clinicalRecipients = [...adminUsers, ...clinicalUsers];
    for (const lead of movedIn) {
      const status = await residentClinicalStatus(ctx, lead._id, today, todayMs);
      const name = `${lead.firstName} ${lead.lastName}`;
      const messages = [
        ...status.weightFlags.map((f) => ({ type: "weight_loss", title: "Significant Weight Loss", body: `${name}: ${f}. Notify the nurse and physician.` })),
        ...status.reviews.filter((r) => r.status === "overdue").map((r) => ({
          type: "review_overdue", title: `${r.label} Overdue`, body: `${name}'s ${r.label.toLowerCase()} was due ${r.dueDate}.`,
        })),
      ];
      if (messages.length === 0) continue;
      // Only staff at the resident's community (or with no community set, e.g. admins) get it
      const recipients = clinicalRecipients.filter((u) => !u.locationId || !lead.locationId || u.locationId === lead.locationId);
      for (const recipient of recipients) {
        const prefs = await getPrefs(recipient._id);
        if (!prefs.clinicalReviewAlerts) continue;
        for (const m of messages) await sendAlert(ctx, sent, recipient._id, m.type, m.title, m.body, lead._id);
      }
    }

    // 10b. Medication oversight: overdue 6-month reviews and nurse co-signs past 72 hours
    const nurseRecipients = clinicalRecipients.filter((u) => u.role === "nursing" || u.role === "clinical" || u.role === "admin");
    const forLocation = (locationId: Id<"locations"> | undefined) =>
      nurseRecipients.filter((u) => !u.locationId || !locationId || u.locationId === locationId);
    for (const lead of movedIn) {
      const last = await ctx.db.query("med_reviews").withIndex("by_lead_and_date", (q) => q.eq("leadId", lead._id)).order("desc").first();
      const due = medReviewDue({ moveInDate: lead.moveInDate ?? null, lastReviewDate: last?.reviewDate ?? null, today });
      if (due.status !== "overdue") continue;
      for (const recipient of forLocation(lead.locationId)) {
        if (!(await getPrefs(recipient._id)).clinicalReviewAlerts) continue;
        await sendAlert(ctx, sent, recipient._id, "med_review_overdue", "Medication Review Overdue",
          `${lead.firstName} ${lead.lastName}'s 6-month medication review was due ${due.dueDate}.`, lead._id);
      }
    }
    const cosignCutoff = new Date(todayMs - COSIGN_HOURS * 3_600_000).toISOString();
    const lateCosigns = await ctx.db
      .query("med_cosigns")
      .withIndex("by_status_and_entered", (q) => q.eq("status", "pending").lt("enteredAt", cosignCutoff))
      .take(200);
    for (const c of lateCosigns) {
      for (const recipient of forLocation(c.locationId)) {
        if (!(await getPrefs(recipient._id)).clinicalReviewAlerts) continue;
        await sendAlert(ctx, sent, recipient._id, "cosign_overdue", "Nurse Co-sign Overdue",
          `${c.medName} (${c.action}) entered by ${c.enteredByName} has not been co-signed within ${COSIGN_HOURS} hours.`, c.leadId);
      }
    }
  },
});

// ─── Public: Notification Preferences ────────────────────────────────────────

export const getAlertPreferences = query({
  args: {},
  handler: async (ctx) => {
    const user = await getUser(ctx);
    if (!user) return null;
    const prefs = await ctx.db
      .query("notification_preferences")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .unique();
    return {
      userId: user._id,
      overdueTaskAlerts: prefs?.overdueTaskAlerts ?? true,
      moveInAlerts: prefs?.moveInAlerts ?? true,
      eSignAlerts: prefs?.eSignAlerts ?? true,
      documentAlerts: prefs?.documentAlerts ?? true,
      workOrderOverdueAlerts: prefs?.workOrderOverdueAlerts ?? true,
      familyMessageAlerts: prefs?.familyMessageAlerts ?? true,
      incidentAlerts: prefs?.incidentAlerts ?? true,
      medPassAlerts: prefs?.medPassAlerts ?? false,
      timeOffAlerts: prefs?.timeOffAlerts ?? true,
      carePlanReviewAlerts: prefs?.carePlanReviewAlerts ?? true,
      clinicalReviewAlerts: prefs?.clinicalReviewAlerts ?? true,
    };
  },
});

export const saveAlertPreferences = mutation({
  args: {
    overdueTaskAlerts: v.boolean(),
    moveInAlerts: v.boolean(),
    eSignAlerts: v.boolean(),
    documentAlerts: v.boolean(),
    workOrderOverdueAlerts: v.optional(v.boolean()),
    familyMessageAlerts: v.optional(v.boolean()),
    incidentAlerts: v.optional(v.boolean()),
    medPassAlerts: v.optional(v.boolean()),
    timeOffAlerts: v.optional(v.boolean()),
    carePlanReviewAlerts: v.optional(v.boolean()),
    clinicalReviewAlerts: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const existing = await ctx.db
      .query("notification_preferences")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, args);
    } else {
      await ctx.db.insert("notification_preferences", {
        userId: user._id,
        overdueTaskAlerts: args.overdueTaskAlerts,
        moveInAlerts: args.moveInAlerts,
        eSignAlerts: args.eSignAlerts,
        documentAlerts: args.documentAlerts,
        workOrderOverdueAlerts: args.workOrderOverdueAlerts,
        familyMessageAlerts: args.familyMessageAlerts,
        incidentAlerts: args.incidentAlerts,
        medPassAlerts: args.medPassAlerts,
        timeOffAlerts: args.timeOffAlerts,
        carePlanReviewAlerts: args.carePlanReviewAlerts,
        clinicalReviewAlerts: args.clinicalReviewAlerts,
      });
    }
  },
});

// ─── Internal query for stats ─────────────────────────────────────────────────

export const getAlertStats = internalQuery({
  args: {},
  handler: async (ctx) => {
    const today = new Date().toISOString().slice(0, 10);
    const [overdueTasks, pendingSigns] = await Promise.all([countOverdueTasks(ctx, today), countPendingSigns(ctx)]);
    return { overdueTasks, pendingSigns };
  },
});

// ─── Public stats + digest for dashboard/notifications page ──────────────────

export const getPublicAlertStats = query({
  args: {},
  handler: async (ctx): Promise<{ overdueTasks: number; pendingSigns: number } | null> => {
    const user = await getUser(ctx);
    if (!user) return null;
    if (user.role !== "admin" && user.role !== "sales") return null;

    const today = new Date().toISOString().slice(0, 10);
    const [overdueTasks, pendingSigns] = await Promise.all([countOverdueTasks(ctx, today), countPendingSigns(ctx)]);
    return { overdueTasks, pendingSigns };
  },
});

/** Full daily digest for the admin dashboard panel */
export const getDailyDigest = query({
  args: {},
  handler: async (ctx): Promise<{
    overdueTasks: number;
    overdueWorkOrders: number;
    pendingSigns: number;
    unreadFamilyMessages: number;
    todayIncidents: number;
    pendingTimeOff: number;
    upcomingMoveIns7: number;
    upcomingMoveIns1: number;
  } | null> => {
    const user = await getUser(ctx);
    if (!user || user.role !== "admin") return null;

    const today = new Date().toISOString().slice(0, 10);
    const todayMs = Date.now();

    // Tasks
    const overdueTasks = await countOverdueTasks(ctx, today);

    // Work orders
    const openOrders = await ctx.db.query("work_orders").withIndex("by_status", (q) => q.eq("status", "open")).collect();
    const inProgressOrders = await ctx.db.query("work_orders").withIndex("by_status", (q) => q.eq("status", "in_progress")).collect();
    const overdueWorkOrders = [...openOrders, ...inProgressOrders].filter((o) => o.dueDate && o.dueDate < today).length;

    // E-signs
    const pendingSigns = await countPendingSigns(ctx);

    // Residents whose family message has gone unread by staff for 24h+
    const unreadFamilyMessages = await staleFamilyThreadCount(ctx, todayMs - 24 * 3600000);

    // Incidents filed today (newest first, so stop as soon as we pass midnight)
    const todayStart = new Date(today + "T00:00:00Z").getTime();
    const recentIncidents = await ctx.db.query("incidents").order("desc").take(200);
    const todayIncidents = recentIncidents.filter((i) => i._creationTime >= todayStart).length;

    // Time off
    const pendingTimeOffReqs = await ctx.db.query("time_off_requests").withIndex("by_status", (q) => q.eq("status", "pending")).collect();
    const pendingTimeOff = pendingTimeOffReqs.length;

    // Upcoming move-ins
    const in7 = new Date(todayMs + 7 * 86400000).toISOString().slice(0, 10);
    const in1 = new Date(todayMs + 1 * 86400000).toISOString().slice(0, 10);
    const approvedLeads = await ctx.db.query("leads").withIndex("by_stage", (q) => q.eq("stage", "approved")).collect();
    const upcomingMoveIns7 = approvedLeads.filter((l) => (l as { moveInDate?: string }).moveInDate === in7).length;
    const upcomingMoveIns1 = approvedLeads.filter((l) => (l as { moveInDate?: string }).moveInDate === in1).length;

    return {
      overdueTasks,
      overdueWorkOrders,
      pendingSigns,
      unreadFamilyMessages,
      todayIncidents,
      pendingTimeOff,
      upcomingMoveIns7,
      upcomingMoveIns1,
    };
  },
});
