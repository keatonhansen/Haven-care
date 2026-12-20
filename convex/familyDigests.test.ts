import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { buildDigestPrompt, hasDigestContent } from "./familyDigestPrompt";

async function setup() {
  const t = convexTest(schema, modules);
  const staff = t.withIdentity({ subject: "staff", email: "staff@example.com" });
  await staff.mutation(api.users.updateCurrentUser, {});
  const staffUser = await staff.query(api.users.getCurrentUser, {});
  const ids = await t.run(async (ctx) => {
    const lead = (first: string) =>
      ctx.db.insert("leads", { firstName: first, lastName: "Doe", stage: "moved_in", createdBy: staffUser!._id });
    const mine = await lead("Jane");
    const other = await lead("Bob");
    await ctx.db.insert("family_access", {
      leadId: mine, inviteEmail: "fam@example.com", tokenIdentifier: "https://issuer|fam",
      name: "Sam", accessLevel: "view", active: true, createdBy: staffUser!._id,
    });
    return { mine, other };
  });
  const family = t.withIdentity({ subject: "fam", issuer: "https://issuer", tokenIdentifier: "https://issuer|fam", email: "fam@example.com" });
  return { t, family, ...ids };
}

const finished = (runId: string, status: "completed" | "failed" | "capped", output: string | null) => ({
  runId, threadId: "t1", agentId: "a", status, output,
  error: status === "failed" ? { code: "out_of_credits", message: "dev only" } : null,
  cappedReason: status === "capped" ? "steps" : null, usage: null, endUser: null,
});

describe("family weekly summaries", () => {
  it("saves the run's reply and shows it only to that resident's family", async () => {
    const { t, family, mine, other } = await setup();
    await t.run((ctx) =>
      ctx.db.insert("family_digests", {
        leadId: mine, runId: "r1", threadId: "t1", status: "running", summary: null, requestedAt: new Date().toISOString(),
      }),
    );
    await t.mutation(internal.familyDigests.onRunFinished, finished("r1", "completed", "Jane had a lovely week."));

    const view = await family.query(api.familyDigests.latestForResident, { leadId: mine });
    expect(view.summary?.text).toBe("Jane had a lovely week.");
    expect(view.latestStatus).toBe("completed");
    // Linked to Jane only: Bob's summary and records stay closed.
    await expect(family.query(api.familyDigests.latestForResident, { leadId: other })).rejects.toThrow(/Access denied/);
    await expect(t.query(api.familyDigests.latestForResident, { leadId: mine })).rejects.toThrow(/Not authenticated/);
  });

  it("keeps the last good summary and reports a failed run by code only", async () => {
    const { t, family, mine } = await setup();
    await t.run(async (ctx) => {
      await ctx.db.insert("family_digests", {
        leadId: mine, runId: "old", threadId: "t0", status: "completed", summary: "Last week.",
        requestedAt: "2026-12-01T00:00:00.000Z", finishedAt: "2026-12-01T00:01:00.000Z",
      });
      await ctx.db.insert("family_digests", {
        leadId: mine, runId: "r2", threadId: "t1", status: "running", summary: null, requestedAt: new Date().toISOString(),
      });
    });
    await t.mutation(internal.familyDigests.onRunFinished, finished("r2", "failed", "partial"));
    const view = await family.query(api.familyDigests.latestForResident, { leadId: mine });
    expect(view.summary?.text).toBe("Last week.");
    expect(view.latestStatus).toBe("failed");
    expect(view.latestErrorCode).toBe("out_of_credits");
  });

  it("ignores runs from other jobs", async () => {
    const { t } = await setup();
    await expect(t.mutation(internal.familyDigests.onRunFinished, finished("unknown", "completed", "x"))).resolves.toBeNull();
  });

  it("starts no paid run when there is nothing new, or one ran this week", async () => {
    const { t, mine } = await setup();
    await t.mutation(internal.familyDigests.startForResident, { leadId: mine });
    expect(await t.run((ctx) => ctx.db.query("family_digests").collect())).toHaveLength(0);

    await t.run((ctx) =>
      ctx.db.insert("family_digests", {
        leadId: mine, runId: "r", threadId: "t", status: "completed", summary: "s", requestedAt: new Date().toISOString(),
      }),
    );
    await t.mutation(internal.familyDigests.startForResident, { leadId: mine });
    expect(await t.run((ctx) => ctx.db.query("family_digests").collect())).toHaveLength(1);
  });
});

describe("digest prompt", () => {
  const empty = { firstName: "Jane", updates: [], goals: [], events: [], appointments: [], rides: [] };
  it("needs news, not just standing care goals", () => {
    expect(hasDigestContent({ ...empty, goals: [{ category: "social", goal: "Join bingo" }] })).toBe(false);
    expect(hasDigestContent({ ...empty, events: [{ date: "2026-12-21", title: "Carols" }] })).toBe(true);
  });
  it("lists only the given facts and marks empty sections", () => {
    const text = buildDigestPrompt({ ...empty, updates: [{ date: "2026-12-18", category: "activity", content: "Painted" }] });
    expect(text).toContain("2026-12-18 (activity): Painted");
    expect(text).toContain("Upcoming rides:\n- (none)");
  });
});
