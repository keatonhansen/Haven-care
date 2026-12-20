import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, canAccessLocation } from "./locationScope.ts";
import { scoreLead, reachedStage, isMovedIn, type LeadSource, type ScoreTier } from "./leadScore.ts";
import { can } from "./permissionGuard.ts";

const DAY = 86_400_000;
// Upper bounds per request keep every query within Convex read limits
// (leads x activities must stay well under the 16k documents-read cap).
const MAX_LEADS = 400;
const ACTIVITIES_PER_LEAD = 25;

const sourceValidator = v.union(
  v.literal("website"), v.literal("referral"), v.literal("walk_in"), v.literal("phone"),
  v.literal("social_media"), v.literal("hospital"), v.literal("other"),
);

async function requireSalesUser(ctx: QueryCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  if (!(await can(ctx, user, "sales_insights", "view"))) throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
  return user;
}

// Corporate may narrow to one location; everyone else is pinned to their own.
function effectiveLocation(user: Doc<"users">, requested?: Id<"locations">) {
  return user.role === "corporate" ? requested : user.locationId;
}

async function scopedLeads(ctx: QueryCtx, user: Doc<"users">, locationId?: Id<"locations">) {
  if (locationId) {
    return ctx.db.query("leads").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(MAX_LEADS);
  }
  if (user.role !== "corporate") return [];
  return ctx.db.query("leads").take(MAX_LEADS);
}

async function activitiesFor(ctx: QueryCtx, leadId: Id<"leads">) {
  const rows = await ctx.db.query("activities").withIndex("by_lead", (q) => q.eq("leadId", leadId)).order("desc").take(ACTIVITIES_PER_LEAD);
  return rows.map((a) => ({ type: a.type, at: a._creationTime, userId: a.userId }));
}

type SourceKey = LeadSource | "unknown";

type SourceRow = {
  source: SourceKey; leads: number; toured: number; moveIns: number; lost: number;
  tourRate: number; conversionRate: number; spend: number;
  costPerLead: number | null; costPerMoveIn: number | null; avgDaysToMoveIn: number | null;
};

type StaffRow = {
  userId: Id<"users">; name: string; leads: number; activeLeads: number; touches30d: number;
  calls30d: number; toured: number; moveIns: number; conversionRate: number; avgScore: number | null;
};

type HotLead = {
  leadId: Id<"leads">; name: string; stage: Doc<"leads">["stage"]; source: SourceKey;
  score: number; tier: ScoreTier; lastTouchAt: number | null; ownerName: string;
};

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0);
const money = (n: number) => Math.round(n * 100) / 100;

function monthsBetween(start: number, end: number): string[] {
  const out: string[] = [];
  const d = new Date(start);
  d.setUTCDate(1);
  while (d.getTime() <= end) {
    out.push(d.toISOString().slice(0, 7));
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return out;
}

export const getSalesIntel = query({
  args: {
    months: v.number(), // look-back window by lead creation date; 0 = all time
    today: v.string(), // client's local YYYY-MM-DD, used for overdue follow-ups
    locationId: v.optional(v.id("locations")),
  },
  handler: async (ctx, args): Promise<{
    totals: { leads: number; moveIns: number; conversionRate: number; spend: number; costPerLead: number | null; costPerMoveIn: number | null; hot: number; warm: number; cold: number };
    bySource: SourceRow[];
    byStaff: StaffRow[];
    hotLeads: HotLead[];
    truncated: boolean;
  }> => {
    const user = await requireSalesUser(ctx);
    const locationId = effectiveLocation(user, args.locationId);
    const now = Date.now();
    const since = args.months > 0 ? now - args.months * 30 * DAY : 0;

    const all = await scopedLeads(ctx, user, locationId);
    const leads = all.filter((l) => l._creationTime >= since);

    // Spend for the window (all-time = every recorded month)
    const spendRows = locationId
      ? await ctx.db.query("marketing_spend").withIndex("by_location_and_month", (q) => q.eq("locationId", locationId)).take(2000)
      : await ctx.db.query("marketing_spend").take(2000);
    const windowMonths = since > 0 ? new Set(monthsBetween(since, now)) : null;
    const spendBySource: Record<string, number> = {};
    for (const s of spendRows) {
      if (windowMonths && !windowMonths.has(s.month)) continue;
      spendBySource[s.source] = (spendBySource[s.source] ?? 0) + s.amount;
    }

    const users = new Map<Id<"users">, Doc<"users">>();
    const userName = async (id: Id<"users">) => {
      if (!users.has(id)) {
        const u = await ctx.db.get(id);
        if (u) users.set(id, u);
      }
      return users.get(id)?.name ?? users.get(id)?.email ?? "Unknown";
    };

    const sources = new Map<SourceKey, { leads: number; toured: number; moveIns: number; lost: number; days: number[] }>();
    const staff = new Map<Id<"users">, { leads: number; active: number; touches: number; calls: number; toured: number; moveIns: number; scores: number[] }>();
    const tiers = { hot: 0, warm: 0, cold: 0 };
    const hotLeads: HotLead[] = [];

    for (const lead of leads) {
      const acts = await activitiesFor(ctx, lead._id);
      const toured = reachedStage(lead.stage, "tour") || acts.some((a) => a.type === "tour");
      const movedIn = isMovedIn(lead.stage);
      const active = !movedIn && !lead.lostAt;
      const src: SourceKey = lead.source ?? "unknown";

      const s = sources.get(src) ?? { leads: 0, toured: 0, moveIns: 0, lost: 0, days: [] };
      s.leads++;
      if (toured) s.toured++;
      if (movedIn) {
        s.moveIns++;
        if (lead.moveInDate) s.days.push(Math.max(0, (new Date(lead.moveInDate).getTime() - lead._creationTime) / DAY));
      }
      if (lead.lostAt) s.lost++;
      sources.set(src, s);

      // Owner = assigned salesperson, falling back to whoever entered the lead
      const ownerId = lead.assignedTo ?? lead.createdBy;
      const o = staff.get(ownerId) ?? { leads: 0, active: 0, touches: 0, calls: 0, toured: 0, moveIns: 0, scores: [] };
      o.leads++;
      if (toured) o.toured++;
      if (movedIn) o.moveIns++;
      const recent = acts.filter((a) => a.type !== "stage_change" && now - a.at <= 30 * DAY);
      o.touches += recent.length;
      o.calls += recent.filter((a) => a.type === "call").length;

      if (active) {
        o.active++;
        const result = scoreLead(
          { stage: lead.stage, source: lead.source, nextFollowUpDate: lead.nextFollowUpDate, activities: acts },
          now, args.today,
        );
        o.scores.push(result.score);
        tiers[result.tier]++;
        hotLeads.push({
          leadId: lead._id, name: `${lead.firstName} ${lead.lastName}`, stage: lead.stage, source: src,
          score: result.score, tier: result.tier, lastTouchAt: result.lastTouchAt, ownerName: await userName(ownerId),
        });
      }
      staff.set(ownerId, o);
    }

    const bySource: SourceRow[] = [...sources.entries()].map(([source, s]) => {
      const spend = spendBySource[source] ?? 0;
      return {
        source, leads: s.leads, toured: s.toured, moveIns: s.moveIns, lost: s.lost,
        tourRate: pct(s.toured, s.leads), conversionRate: pct(s.moveIns, s.leads), spend,
        costPerLead: spend > 0 && s.leads > 0 ? money(spend / s.leads) : null,
        costPerMoveIn: spend > 0 && s.moveIns > 0 ? money(spend / s.moveIns) : null,
        avgDaysToMoveIn: s.days.length ? Math.round(s.days.reduce((a, b) => a + b, 0) / s.days.length) : null,
      };
    });
    // Sources with spend but no leads still matter: money spent with nothing to show
    for (const [source, spend] of Object.entries(spendBySource)) {
      if (!sources.has(source as SourceKey)) {
        bySource.push({
          source: source as SourceKey, leads: 0, toured: 0, moveIns: 0, lost: 0, tourRate: 0, conversionRate: 0,
          spend, costPerLead: null, costPerMoveIn: null, avgDaysToMoveIn: null,
        });
      }
    }
    bySource.sort((a, b) => b.moveIns - a.moveIns || b.leads - a.leads);

    const byStaff: StaffRow[] = [];
    for (const [userId, o] of staff) {
      byStaff.push({
        userId, name: await userName(userId), leads: o.leads, activeLeads: o.active, touches30d: o.touches,
        calls30d: o.calls, toured: o.toured, moveIns: o.moveIns, conversionRate: pct(o.moveIns, o.leads),
        avgScore: o.scores.length ? Math.round(o.scores.reduce((a, b) => a + b, 0) / o.scores.length) : null,
      });
    }
    byStaff.sort((a, b) => b.moveIns - a.moveIns || b.leads - a.leads);

    const totalSpend = Object.values(spendBySource).reduce((a, b) => a + b, 0);
    const moveIns = leads.filter((l) => isMovedIn(l.stage)).length;
    hotLeads.sort((a, b) => b.score - a.score);

    return {
      totals: {
        leads: leads.length, moveIns, conversionRate: pct(moveIns, leads.length), spend: totalSpend,
        costPerLead: totalSpend > 0 && leads.length > 0 ? money(totalSpend / leads.length) : null,
        costPerMoveIn: totalSpend > 0 && moveIns > 0 ? money(totalSpend / moveIns) : null,
        ...tiers,
      },
      bySource, byStaff, hotLeads: hotLeads.slice(0, 10),
      truncated: all.length >= MAX_LEADS,
    };
  },
});

// Scores for every active lead in scope, keyed by lead id (pipeline cards).
export const listScores = query({
  args: { today: v.string(), locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args): Promise<Record<string, { score: number; tier: ScoreTier }>> => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "sales_insights", "view"))) return {};
    const leads = await scopedLeads(ctx, user, effectiveLocation(user, args.locationId));
    const now = Date.now();
    const out: Record<string, { score: number; tier: ScoreTier }> = {};
    for (const lead of leads) {
      if (isMovedIn(lead.stage) || lead.lostAt) continue;
      const acts = await activitiesFor(ctx, lead._id);
      const { score, tier } = scoreLead({ stage: lead.stage, source: lead.source, nextFollowUpDate: lead.nextFollowUpDate, activities: acts }, now, args.today);
      out[lead._id] = { score, tier };
    }
    return out;
  },
});

// Full score breakdown for one lead (lead detail page).
export const getLeadScore = query({
  args: { leadId: v.id("leads"), today: v.string() },
  handler: async (ctx, args): Promise<{ score: number; tier: ScoreTier; reasons: string[]; lastTouchAt: number | null; touches30d: number; calls30d: number } | null> => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const lead = await ctx.db.get(args.leadId);
    if (!lead || !canAccessLocation(user, lead.locationId)) return null;
    if (isMovedIn(lead.stage) || lead.lostAt) return null;
    const acts = await activitiesFor(ctx, lead._id);
    const now = Date.now();
    const recent = acts.filter((a) => a.type !== "stage_change" && now - a.at <= 30 * DAY);
    return {
      ...scoreLead({ stage: lead.stage, source: lead.source, nextFollowUpDate: lead.nextFollowUpDate, activities: acts }, now, args.today),
      touches30d: recent.length,
      calls30d: recent.filter((a) => a.type === "call").length,
    };
  },
});

// ─── Marketing spend by source ────────────────────────────────────────────────

export const listSpend = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await requireSalesUser(ctx);
    const locationId = effectiveLocation(user, args.locationId);
    const rows = locationId
      ? await ctx.db.query("marketing_spend").withIndex("by_location_and_month", (q) => q.eq("locationId", locationId)).order("desc").take(200)
      : await ctx.db.query("marketing_spend").withIndex("by_month").order("desc").take(200);
    return rows;
  },
});

export const saveSpend = mutation({
  args: {
    id: v.optional(v.id("marketing_spend")),
    source: sourceValidator,
    month: v.string(),
    amount: v.number(),
    note: v.optional(v.string()),
    locationId: v.optional(v.id("locations")),
  },
  handler: async (ctx, args) => {
    const user = await requireSalesUser(ctx);
    if (!/^\d{4}-\d{2}$/.test(args.month)) throw new ConvexError({ message: "Month must be YYYY-MM", code: "BAD_REQUEST" });
    if (!Number.isFinite(args.amount) || args.amount < 0) throw new ConvexError({ message: "Amount must be zero or more", code: "BAD_REQUEST" });
    const locationId = user.role === "corporate" ? args.locationId : user.locationId;
    if (user.role !== "corporate" && !locationId) throw new ConvexError({ message: "No location assigned", code: "FORBIDDEN" });
    const fields = { source: args.source, month: args.month, amount: money(args.amount), note: args.note?.trim() || undefined, locationId };

    if (args.id) {
      const existing = await ctx.db.get(args.id);
      if (!existing) throw new ConvexError({ message: "Spend entry not found", code: "NOT_FOUND" });
      if (user.role !== "corporate" && existing.locationId !== user.locationId) throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
      await ctx.db.patch(args.id, fields);
      return args.id;
    }
    return ctx.db.insert("marketing_spend", { ...fields, createdBy: user._id });
  },
});

export const deleteSpend = mutation({
  args: { id: v.id("marketing_spend") },
  handler: async (ctx, args) => {
    const user = await requireSalesUser(ctx);
    const existing = await ctx.db.get(args.id);
    if (!existing) return null;
    if (user.role !== "corporate" && existing.locationId !== user.locationId) throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
    await ctx.db.delete(args.id);
    return null;
  },
});

// Assign a lead to a salesperson so conversions are credited correctly.
export const assignLead = mutation({
  args: { leadId: v.id("leads"), assignedTo: v.optional(v.id("users")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const lead = await ctx.db.get(args.leadId);
    if (!lead) throw new ConvexError({ message: "Lead not found", code: "NOT_FOUND" });
    if (!canAccessLocation(user, lead.locationId)) throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
    if (args.assignedTo) {
      const assignee = await ctx.db.get(args.assignedTo);
      if (!assignee) throw new ConvexError({ message: "User not found", code: "NOT_FOUND" });
    }
    await ctx.db.patch(args.leadId, { assignedTo: args.assignedTo });
    return null;
  },
});
