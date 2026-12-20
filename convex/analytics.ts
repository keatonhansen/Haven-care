import { stableToken } from "./authIdentity";
import { query } from "./residentServer";
import { v } from "convex/values";
import { ConvexError } from "convex/values";
import type { QueryCtx } from "./_generated/server";

async function getUser(ctx: QueryCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
    .unique();
}

export type StageCount = { stage: string; count: number };
export type SourceCount = { source: string; count: number };
export type MonthlyCount = { month: string; moveIns: number; moveOuts: number; newLeads: number };
export type LostReasonCount = { reason: string; count: number };

export type AnalyticsData = {
  totalLeads: number;
  totalResidents: number;
  totalCapacity: number;
  occupancyRate: number;
  stageCounts: StageCount[];
  sourceCounts: SourceCount[];
  monthlyCounts: MonthlyCount[];
  conversionRate: number; // inquiry → moved_in
  avgDaysToMoveIn: number | null;
  lostCount: number;
  lostReasonCounts: LostReasonCount[];
};

export const getAnalytics = query({
  args: { capacityOverride: v.optional(v.number()) },
  handler: async (ctx, args): Promise<AnalyticsData> => {
    const user = await getUser(ctx);
    if (!user)
      throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });

    // Only privileged roles
    const allowed = ["admin", "corporate", "sales", "billing", "clinical", "marketing"];
    if (!allowed.includes(user.role ?? "")) {
      throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
    }

    const leads = await ctx.db.query("leads").collect();

    const totalCapacity = args.capacityOverride ?? 60;
    const residents = leads.filter((l) => l.stage === "moved_in");
    const occupancyRate = totalCapacity > 0 ? Math.round((residents.length / totalCapacity) * 100) : 0;

    // Stage counts
    const stageOrder = ["inquiry", "tour", "application", "approved", "moved_in", "moved_out"];
    const stageCounts: StageCount[] = stageOrder.map((stage) => ({
      stage,
      count: leads.filter((l) => l.stage === stage).length,
    }));

    // Source counts
    const sourceMap: Record<string, number> = {};
    for (const lead of leads) {
      const src = lead.source ?? "unknown";
      sourceMap[src] = (sourceMap[src] ?? 0) + 1;
    }
    const sourceCounts: SourceCount[] = Object.entries(sourceMap)
      .map(([source, count]) => ({ source, count }))
      .sort((a, b) => b.count - a.count);

    // Monthly counts — last 12 months
    const now = new Date();
    const months: MonthlyCount[] = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const year = d.getFullYear();
      const month = d.getMonth(); // 0-indexed
      const label = d.toLocaleString("default", { month: "short", year: "2-digit" });

      const inMonth = (ts: number) => {
        const dt = new Date(ts);
        return dt.getFullYear() === year && dt.getMonth() === month;
      };

      const moveIns = leads.filter(
        (l) => l.stage === "moved_in" && l.moveInDate
          ? (() => { const md = new Date(l.moveInDate!); return md.getFullYear() === year && md.getMonth() === month; })()
          : false,
      ).length;

      const moveOuts = leads.filter(
        (l) => l.stage === "moved_out" && l.moveOutDate
          ? (() => { const md = new Date(l.moveOutDate!); return md.getFullYear() === year && md.getMonth() === month; })()
          : false,
      ).length;

      const newLeads = leads.filter((l) => inMonth(l._creationTime)).length;

      months.push({ month: label, moveIns, moveOuts, newLeads });
    }

    // Conversion rate: moved_in / total inquiries ever created
    const totalInquiriesEver = leads.length; // every lead starts somewhere
    const totalMoveIns = leads.filter((l) => l.stage === "moved_in" || l.stage === "moved_out").length;
    const conversionRate = totalInquiriesEver > 0
      ? Math.round((totalMoveIns / totalInquiriesEver) * 100)
      : 0;

    // Avg days from creation to move-in
    const movedInWithDate = leads.filter((l) => (l.stage === "moved_in" || l.stage === "moved_out") && l.moveInDate);
    let avgDaysToMoveIn: number | null = null;
    if (movedInWithDate.length > 0) {
      const total = movedInWithDate.reduce((sum, l) => {
        const created = new Date(l._creationTime);
        const moved = new Date(l.moveInDate!);
        return sum + Math.max(0, Math.round((moved.getTime() - created.getTime()) / (1000 * 60 * 60 * 24)));
      }, 0);
      avgDaysToMoveIn = Math.round(total / movedInWithDate.length);
    }

    // Lost/disqualified lead reasons
    const lostLeads = leads.filter((l) => l.lostAt);
    const lostReasonMap: Record<string, number> = {};
    for (const lead of lostLeads) {
      const reason = lead.lostReason ?? "other";
      lostReasonMap[reason] = (lostReasonMap[reason] ?? 0) + 1;
    }
    const lostReasonCounts: LostReasonCount[] = Object.entries(lostReasonMap)
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count);

    return {
      totalLeads: leads.filter((l) => !["moved_in", "moved_out"].includes(l.stage) && !l.lostAt).length,
      totalResidents: residents.length,
      totalCapacity,
      occupancyRate,
      stageCounts,
      sourceCounts,
      monthlyCounts: months,
      conversionRate,
      avgDaysToMoveIn,
      lostCount: lostLeads.length,
      lostReasonCounts,
    };
  },
});
