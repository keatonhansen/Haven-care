import { stableToken } from "./authIdentity";
import { mutation, query } from "./residentServer";
import { v } from "convex/values";
import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { canAccessLocation } from "./locationScope.ts";
import { flagSignificantChange } from "./significantChangeFlag.ts";

// ─── Normal ranges (for flagging out-of-range readings) ───────────────────────

export const NORMAL_RANGES = {
  weight:      { min: 60,  max: 400 },  // lbs — only flag extremes
  systolic:    { min: 90,  max: 140 },  // mmHg
  diastolic:   { min: 60,  max: 90  },  // mmHg
  pulse:       { min: 50,  max: 100 },  // bpm
  oxygenSat:   { min: 94,  max: 100 },  // %
  glucose:     { min: 70,  max: 180 },  // mg/dL
  temperature: { min: 97,  max: 99.5 }, // °F
} as const;

type VitalKey = keyof typeof NORMAL_RANGES;

export function isOutOfRange(key: VitalKey, value: number): boolean {
  const r = NORMAL_RANGES[key];
  return value < r.min || value > r.max;
}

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

// ─── Log a vitals reading ─────────────────────────────────────────────────────

export const logVitals = mutation({
  args: {
    leadId: v.id("leads"),
    recordedAt: v.string(),
    weight: v.optional(v.number()),
    systolic: v.optional(v.number()),
    diastolic: v.optional(v.number()),
    pulse: v.optional(v.number()),
    oxygenSat: v.optional(v.number()),
    glucose: v.optional(v.number()),
    temperature: v.optional(v.number()),
    position: v.optional(v.union(v.literal("sitting"), v.literal("standing"), v.literal("lying"))),
    notes: v.optional(v.string()),
    // Opens a significant-change entry (24-hr family notice + reassessment task)
    significantChange: v.optional(v.boolean()),
    changeNote: v.optional(v.string()),
    observedDate: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const id = await ctx.db.insert("vitals", {
      leadId: args.leadId,
      recordedAt: args.recordedAt,
      recordedBy: user._id,
      recordedByName: user.name,
      weight: args.weight,
      systolic: args.systolic,
      diastolic: args.diastolic,
      pulse: args.pulse,
      oxygenSat: args.oxygenSat,
      glucose: args.glucose,
      temperature: args.temperature,
      position: args.position,
      notes: args.notes,
    });
    if (args.significantChange) {
      const lead = await ctx.db.get(args.leadId);
      if (!lead || !canAccessLocation(user, lead.locationId)) throw new ConvexError({ message: "This resident is at another community", code: "FORBIDDEN" });
      const at = new Date(args.recordedAt);
      const observedAt = Number.isNaN(at.getTime()) || at.getTime() > Date.now() ? new Date().toISOString() : at.toISOString();
      await flagSignificantChange(ctx, user, lead, {
        observedAt, observedDate: args.observedDate ?? observedAt.slice(0, 10),
        change: args.changeNote?.trim() || `Change in vitals: ${args.notes?.trim() || "see the vitals reading"}`,
        source: "vitals", sourceId: id,
      });
    }
    return id;
  },
});

// ─── Update a vitals reading ──────────────────────────────────────────────────

export const updateVitals = mutation({
  args: {
    id: v.id("vitals"),
    weight: v.optional(v.number()),
    systolic: v.optional(v.number()),
    diastolic: v.optional(v.number()),
    pulse: v.optional(v.number()),
    oxygenSat: v.optional(v.number()),
    glucose: v.optional(v.number()),
    temperature: v.optional(v.number()),
    position: v.optional(v.union(v.literal("sitting"), v.literal("standing"), v.literal("lying"))),
    notes: v.optional(v.string()),
    recordedAt: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireUser(ctx);
    const { id, ...fields } = args;
    await ctx.db.patch(id, fields);
  },
});

// ─── Delete a vitals reading ──────────────────────────────────────────────────

export const deleteVitals = mutation({
  args: { id: v.id("vitals") },
  handler: async (ctx, args) => {
    await requireUser(ctx);
    await ctx.db.delete(args.id);
  },
});

// ─── List vitals for a resident (paginated, newest first) ────────────────────

export const listForLead = query({
  args: {
    leadId: v.id("leads"),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<{
    _id: Id<"vitals">;
    leadId: Id<"leads">;
    recordedAt: string;
    recordedBy: Id<"users">;
    recordedByName?: string;
    weight?: number;
    systolic?: number;
    diastolic?: number;
    pulse?: number;
    oxygenSat?: number;
    glucose?: number;
    temperature?: number;
    position?: "sitting" | "standing" | "lying";
    notes?: string;
    _creationTime: number;
  }[]> => {
    await requireUser(ctx);
    const limit = args.limit ?? 50;
    return await ctx.db
      .query("vitals")
      .withIndex("by_lead_and_recorded", (q) => q.eq("leadId", args.leadId))
      .order("desc")
      .take(limit);
  },
});

// ─── Latest reading per vital (for sparklines / quick summary) ───────────────

export const latestForLead = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args): Promise<{
    weight?: number;
    systolic?: number;
    diastolic?: number;
    pulse?: number;
    oxygenSat?: number;
    glucose?: number;
    temperature?: number;
    recordedAt?: string;
  }> => {
    await requireUser(ctx);
    const latest = await ctx.db
      .query("vitals")
      .withIndex("by_lead_and_recorded", (q) => q.eq("leadId", args.leadId))
      .order("desc")
      .first();
    if (!latest) return {};
    return {
      weight: latest.weight,
      systolic: latest.systolic,
      diastolic: latest.diastolic,
      pulse: latest.pulse,
      oxygenSat: latest.oxygenSat,
      glucose: latest.glucose,
      temperature: latest.temperature,
      recordedAt: latest.recordedAt,
    };
  },
});
