import { stableToken } from "./authIdentity";
import { query, mutation } from "./residentServer";
import { v, ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";

// ─── Auth helper ──────────────────────────────────────────────────────────────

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

// ─── Onboarding progress helper ───────────────────────────────────────────────

const ONBOARDING_BOOL_FIELDS: (keyof Doc<"onboarding_checklists">)[] = [
  "roomAssigned", "roomInspected", "internetSetup", "tvMountDone",
  "phoneMountDone", "roomKeyProvided",
  "nursingBriefed", "cnaBriefed", "diningBriefed", "activitiesBriefed",
  "housekeepingBriefed", "driverBriefed", "medTechBriefed",
  "day1Checkin", "day3Checkin", "day7Checkin",
];

function onboardingProgress(c: Doc<"onboarding_checklists"> | null): number {
  if (!c) return 0;
  const done = ONBOARDING_BOOL_FIELDS.filter((f) => c[f] === true).length;
  return Math.round((done / ONBOARDING_BOOL_FIELDS.length) * 100);
}

const MOVEOUT_BOOL_FIELDS = [
  "roomInspectionDone", "keysReturned", "finalBillSent", "finalBillPaid",
  "releaseFormSigned", "medicalRecordsTransferred", "belongingsRemoved", "roomCleaned",
] as const;

function moveOutProgress(c: Doc<"move_out_checklists"> | null): number {
  if (!c) return 0;
  const done = MOVEOUT_BOOL_FIELDS.filter((f) => c[f] === true).length;
  return Math.round((done / MOVEOUT_BOOL_FIELDS.length) * 100);
}

// ─── Overview: all residents in active move-in/out flow ──────────────────────

export type ResidentWorkflowSummary = {
  lead: Doc<"leads">;
  type: "move_in" | "move_out";
  onboardingProgress: number;
  moveOutProgress: number;
  onboardingComplete: boolean;
  moveOutComplete: boolean;
  tracking: Doc<"move_in_tracking"> | null;
};

export const overview = query({
  args: {},
  handler: async (ctx): Promise<ResidentWorkflowSummary[]> => {
    await requireUser(ctx);

    const [movedIn, movedOut] = await Promise.all([
      ctx.db.query("leads").withIndex("by_stage", (q) => q.eq("stage", "moved_in")).collect(),
      ctx.db.query("leads").withIndex("by_stage", (q) => q.eq("stage", "moved_out")).collect(),
    ]);

    const all = [
      ...movedIn.map((l) => ({ lead: l, type: "move_in" as const })),
      ...movedOut.map((l) => ({ lead: l, type: "move_out" as const })),
    ];

    return Promise.all(all.map(async ({ lead, type }) => {
      const [onboarding, moveOut, tracking] = await Promise.all([
        ctx.db.query("onboarding_checklists").withIndex("by_lead", (q) => q.eq("leadId", lead._id)).unique(),
        ctx.db.query("move_out_checklists").withIndex("by_lead", (q) => q.eq("leadId", lead._id)).first(),
        ctx.db.query("move_in_tracking").withIndex("by_lead", (q) => q.eq("leadId", lead._id)).unique(),
      ]);
      return {
        lead,
        type,
        onboardingProgress: onboardingProgress(onboarding),
        moveOutProgress: moveOutProgress(moveOut),
        onboardingComplete: !!onboarding?.completedAt,
        moveOutComplete: !!moveOut?.completedAt,
        tracking: tracking ?? null,
      };
    }));
  },
});

// ─── Get tracking for a resident ─────────────────────────────────────────────

export const getTracking = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args): Promise<Doc<"move_in_tracking"> | null> => {
    await requireUser(ctx);
    return await ctx.db
      .query("move_in_tracking")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .unique() ?? null;
  },
});

// ─── Upsert move-in tracking ──────────────────────────────────────────────────

export const upsertTracking = mutation({
  args: {
    leadId: v.id("leads"),
    depositAmount: v.optional(v.number()),
    depositStatus: v.optional(v.union(
      v.literal("pending"),
      v.literal("received"),
      v.literal("applied"),
      v.literal("returned"),
    )),
    depositReceivedDate: v.optional(v.string()),
    depositNotes: v.optional(v.string()),
    roomNumber: v.optional(v.string()),
    moveInDate: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Id<"move_in_tracking">> => {
    const user = await requireUser(ctx);
    const { leadId, ...fields } = args;
    const existing = await ctx.db
      .query("move_in_tracking")
      .withIndex("by_lead", (q) => q.eq("leadId", leadId))
      .unique();

    // Also patch leads.unitNumber if roomNumber provided
    if (fields.roomNumber !== undefined) {
      await ctx.db.patch(leadId, { unitNumber: fields.roomNumber });
    }
    if (fields.moveInDate !== undefined) {
      await ctx.db.patch(leadId, { moveInDate: fields.moveInDate });
    }

    if (existing) {
      await ctx.db.patch(existing._id, { ...fields, updatedBy: user._id });
      return existing._id;
    } else {
      return await ctx.db.insert("move_in_tracking", { leadId, ...fields, updatedBy: user._id });
    }
  },
});
