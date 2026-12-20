import { stableToken } from "./authIdentity";
import { internalMutation } from "./_generated/server";
import { query, mutation } from "./residentServer";
import { v, ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel.d.ts";

async function getUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
    .unique();
}

export const getChecklist = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return null;
    return ctx.db
      .query("move_out_checklists")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .first();
  },
});

export const upsertChecklist = mutation({
  args: {
    leadId: v.id("leads"),
    roomInspectionDone: v.optional(v.boolean()),
    roomConditionNotes: v.optional(v.string()),
    keysReturned: v.optional(v.boolean()),
    keysNotes: v.optional(v.string()),
    finalBillSent: v.optional(v.boolean()),
    finalBillPaid: v.optional(v.boolean()),
    billingNotes: v.optional(v.string()),
    releaseFormSigned: v.optional(v.boolean()),
    medicalRecordsTransferred: v.optional(v.boolean()),
    documentsNotes: v.optional(v.string()),
    belongingsRemoved: v.optional(v.boolean()),
    belongingsNotes: v.optional(v.string()),
    roomCleaned: v.optional(v.boolean()),
    housekeepingNotes: v.optional(v.string()),
    moveOutReason: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<void> => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const { leadId, ...fields } = args;
    const existing = await ctx.db
      .query("move_out_checklists")
      .withIndex("by_lead", (q) => q.eq("leadId", leadId))
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, { ...fields, updatedBy: user._id });
    } else {
      await ctx.db.insert("move_out_checklists", { leadId, ...fields, updatedBy: user._id });
    }
  },
});

export const markComplete = mutation({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args): Promise<void> => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const existing = await ctx.db
      .query("move_out_checklists")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .first();
    const now = new Date().toISOString();
    if (existing) {
      await ctx.db.patch(existing._id, {
        completedAt: now,
        completedBy: user._id,
        updatedBy: user._id,
      });
    } else {
      await ctx.db.insert("move_out_checklists", {
        leadId: args.leadId,
        completedAt: now,
        completedBy: user._id,
        updatedBy: user._id,
      });
    }
    // Log activity
    await ctx.db.insert("activities", {
      leadId: args.leadId,
      userId: user._id,
      type: "stage_change",
      content: "Move-out checklist marked complete",
    });
  },
});

export const sendMoveOutNotifications = mutation({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args): Promise<void> => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const checklist = await ctx.db
      .query("move_out_checklists")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .first();
    const now = new Date().toISOString();
    if (checklist) {
      await ctx.db.patch(checklist._id, { notificationsSent: true, notificationsSentAt: now });
    } else {
      await ctx.db.insert("move_out_checklists", {
        leadId: args.leadId,
        notificationsSent: true,
        notificationsSentAt: now,
        updatedBy: user._id,
      });
    }
    await ctx.scheduler.runAfter(0, internal.moveOut.broadcastMoveOut, { leadId: args.leadId });
  },
});

export const broadcastMoveOut = internalMutation({
  args: { leadId: v.id("leads") },
  handler: async (ctx: MutationCtx, args) => {
    const resident = await ctx.db.get(args.leadId);
    if (!resident) return;
    const allUsers = await ctx.db.query("users").collect();
    const name = `${resident.firstName} ${resident.lastName}`;
    const unit = resident.unitNumber ? `Room ${resident.unitNumber}` : "room TBD";
    const moveOutDate = resident.moveOutDate ?? new Date().toISOString().slice(0, 10);

    const roleMessages: Partial<Record<NonNullable<Doc<"users">["role"]>, { title: string; body: string }>> = {
      admin: { title: `Move-out: ${name}`, body: `${name} has moved out of ${unit} on ${moveOutDate}.` },
      sales: { title: `Move-out: ${name}`, body: `${name} has vacated ${unit}. Please update pipeline and follow up for referrals.` },
      billing: { title: `Final billing needed: ${name}`, body: `${name} moved out of ${unit} on ${moveOutDate}. Please issue the final invoice and reconcile the account.` },
      housekeeper: { title: `Room turnover needed: ${unit}`, body: `${name} has moved out. Please clean and reset ${unit} for the next resident.` },
      maintenance: { title: `Post-move-out inspection: ${unit}`, body: `${name} has vacated ${unit}. Please conduct a room inspection and file a report.` },
      nursing: { title: `Resident departed: ${name}`, body: `${name} has moved out of ${unit} on ${moveOutDate}. Please update care records.` },
      clinical: { title: `Resident departed: ${name}`, body: `${name} has moved out of ${unit}. Ensure clinical records are archived and transferred as needed.` },
      med_tech: { title: `Medication reconciliation: ${name}`, body: `${name} has moved out of ${unit}. Please reconcile and return or destroy medications per policy.` },
      scheduling: { title: `Remove from schedule: ${name}`, body: `${name} has moved out of ${unit} on ${moveOutDate}. Remove from all schedules.` },
      activities: { title: `Resident departed: ${name}`, body: `${name} has left the community. Remove from activity rosters.` },
      front_desk: { title: `Move-out complete: ${name}`, body: `${name} has vacated ${unit} on ${moveOutDate}. Keys and access cards should be returned.` },
    };

    for (const staffMember of allUsers) {
      if (!staffMember.role) continue;
      const msg = roleMessages[staffMember.role];
      if (!msg) continue;
      await ctx.db.insert("notifications", {
        userId: staffMember._id,
        type: "move_out",
        title: msg.title,
        body: msg.body,
        leadId: args.leadId,
      });
    }
  },
});

// Summary query for the move-out report page
export const listMoveOuts = query({
  args: {},
  handler: async (ctx) => {
    const user = await getUser(ctx);
    if (!user) return [];
    const movedOut = await ctx.db
      .query("leads")
      .withIndex("by_stage", (q) => q.eq("stage", "moved_out"))
      .collect();
    return Promise.all(
      movedOut.map(async (lead) => {
        const checklist = await ctx.db
          .query("move_out_checklists")
          .withIndex("by_lead", (q) => q.eq("leadId", lead._id))
          .first();
        return { lead, checklist: checklist ?? null };
      }),
    );
  },
});
