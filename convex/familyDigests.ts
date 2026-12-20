import { runFinishedValidator } from "@usehercules/agents/convex";
import { ConvexError, v } from "convex/values";
import { internalMutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel.d.ts";
import { familyAgent } from "./familyPortalAgent";
import { getFamilyAccess } from "./familyPortal";
import { buildDigestPrompt, hasDigestContent, type DigestFacts } from "./familyDigestPrompt";

const DAY_MS = 24 * 60 * 60 * 1000;
// Bounded per weekly run; the org can start at most 60 agent runs a minute, so runs are spaced out.
const MAX_RESIDENTS_PER_RUN = 100;
const SPACING_MS = 3000;

const ymd = (iso: string) => iso.slice(0, 10);

// Weekly cron: find residents whose family has signed in, then start one run per resident.
export const startWeekly = internalMutation({
  args: {},
  handler: async (ctx) => {
    // Only linked entries: the family has signed in at least once.
    const linked = await ctx.db
      .query("family_access")
      .withIndex("by_token", (q) => q.gt("tokenIdentifier", ""))
      .take(500);
    const leadIds = [...new Set(linked.filter((e) => e.active).map((e) => e.leadId))].slice(0, MAX_RESIDENTS_PER_RUN);
    for (const [i, leadId] of leadIds.entries()) {
      await ctx.scheduler.runAfter(i * SPACING_MS, internal.familyDigests.startForResident, { leadId });
    }
    return leadIds.length;
  },
});

async function gatherFacts(ctx: MutationCtx, leadId: Id<"leads">, firstName: string): Promise<DigestFacts> {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const weekAhead = new Date(now + 7 * DAY_MS).toISOString();
  const twoWeeksAhead = new Date(now + 14 * DAY_MS).toISOString();

  const updates = await ctx.db
    .query("family_updates")
    .withIndex("by_lead_and_visible", (q) => q.eq("leadId", leadId).eq("visibleToFamily", true))
    .order("desc")
    .take(20);
  const goals = await ctx.db
    .query("care_plans")
    .withIndex("by_lead_and_status", (q) => q.eq("leadId", leadId).eq("status", "active"))
    .take(10);
  const appointments = await ctx.db
    .query("appointments")
    .withIndex("by_lead", (q) => q.eq("leadId", leadId))
    .filter((q) => q.and(q.gte(q.field("startTime"), nowIso), q.lte(q.field("startTime"), twoWeeksAhead)))
    .take(5);
  const rides = await ctx.db
    .query("rides")
    .withIndex("by_lead_and_pickup", (q) => q.eq("leadId", leadId).gte("pickupTime", nowIso).lte("pickupTime", twoWeeksAhead))
    .take(10);
  const events = await ctx.db
    .query("community_events")
    .withIndex("by_start", (q) => q.gte("startTime", nowIso).lte("startTime", weekAhead))
    .take(10);

  return {
    firstName,
    updates: updates
      .filter((u) => u._creationTime >= now - 7 * DAY_MS)
      .map((u) => ({ date: ymd(new Date(u._creationTime).toISOString()), category: u.category, content: u.content })),
    goals: goals.map((g) => ({ category: g.category, goal: g.goal })),
    appointments: appointments
      .filter((a) => a.status !== "cancelled")
      .map((a) => ({ date: ymd(a.startTime), title: a.title })),
    rides: rides
      .filter((r) => r.status !== "cancelled")
      .map((r) => ({ date: ymd(r.pickupTime), destination: r.destination, purpose: r.purpose })),
    events: events
      .filter((e) => !e.cancelledAt)
      .map((e) => ({ date: ymd(e.startTime), title: e.title, location: e.location })),
  };
}

export const startForResident = internalMutation({
  args: { leadId: v.id("leads") },
  handler: async (ctx, { leadId }) => {
    const resident = await ctx.db.get("leads", leadId);
    if (!resident || resident.stage !== "moved_in") return;

    // Never start a second paid run for the same resident within the week.
    const last = await ctx.db
      .query("family_digests")
      .withIndex("by_lead", (q) => q.eq("leadId", leadId))
      .order("desc")
      .first();
    if (last && (last.status === "running" || Date.parse(last.requestedAt) > Date.now() - 6 * DAY_MS)) return;

    const facts = await gatherFacts(ctx, leadId, resident.firstName);
    if (!hasDigestContent(facts)) return;

    const requestedAt = new Date().toISOString();
    try {
      const { runId, threadId } = await familyAgent.run(ctx, { text: buildDigestPrompt(facts) });
      await ctx.db.insert("family_digests", { leadId, runId, threadId, status: "running", summary: null, requestedAt });
    } catch (error) {
      // A refused start (message too long, busy...) throws; record it so the portal can say so.
      const code =
        error instanceof ConvexError && typeof error.data?.code === "string" ? error.data.code : "send_failed";
      await ctx.db.insert("family_digests", {
        leadId, runId: null, threadId: null, status: "failed", summary: null, errorCode: code,
        requestedAt, finishedAt: requestedAt,
      });
    }
  },
});

// Called once for every Family Portal Agent run that ends.
export const onRunFinished = internalMutation({
  args: runFinishedValidator.fields,
  handler: async (ctx, run) => {
    const digest = await ctx.db
      .query("family_digests")
      .withIndex("by_run", (q) => q.eq("runId", run.runId))
      .unique();
    if (digest === null) return;
    await ctx.db.patch("family_digests", digest._id, {
      status: run.status,
      // A capped run keeps what it wrote; a failed one keeps nothing usable.
      summary: run.status === "failed" ? null : run.output,
      errorCode: run.error?.code,
      finishedAt: new Date().toISOString(),
    });
  },
});

// Family portal: the latest summary for a resident, for signed-in family with access only.
export const latestForResident = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, { leadId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    const access = await getFamilyAccess(ctx, leadId);
    if (!access || !access.active) throw new ConvexError({ message: "Access denied", code: "FORBIDDEN" });

    const recent = await ctx.db
      .query("family_digests")
      .withIndex("by_lead", (q) => q.eq("leadId", leadId))
      .order("desc")
      .take(5);
    const latest = recent[0] ?? null;
    const lastGood = recent.find((d) => d.summary !== null && d.summary.trim() !== "") ?? null;
    return {
      summary: lastGood ? { text: lastGood.summary ?? "", writtenAt: lastGood.finishedAt ?? lastGood.requestedAt, stoppedEarly: lastGood.status === "capped" } : null,
      // How the newest attempt went, so the page can explain a missing or older summary.
      latestStatus: latest ? latest.status : null,
      latestErrorCode: latest?.errorCode ?? null,
    };
  },
});
