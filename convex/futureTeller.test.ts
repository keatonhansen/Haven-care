import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { friendlyReadingError, shouldStartDailyReading } from "./futureTellerLogic";

async function setup() {
  const t = convexTest(schema, modules);
  const alice = t.withIdentity({ subject: "alice", name: "Alice Smith" });
  const bob = t.withIdentity({ subject: "bob", name: "Bob Jones" });
  await alice.mutation(api.users.updateCurrentUser, {});
  await bob.mutation(api.users.updateCurrentUser, {});
  const aliceUser = await alice.query(api.users.getCurrentUser, {});
  return { t, alice, bob, aliceId: aliceUser!._id };
}

const finished = (runId: string, status: "completed" | "failed", output: string | null) => ({
  runId, threadId: "t1", agentId: "a", status, output,
  error: status === "failed" ? { code: "out_of_credits", message: "dev only" } : null,
  cappedReason: null, usage: { credits: 2 }, endUser: null,
});

describe("future teller", () => {
  it("saves the reply on the user's row and shows it only to that user", async () => {
    const { t, alice, bob, aliceId } = await setup();
    await t.run((ctx) =>
      ctx.db.insert("future_readings", {
        userId: aliceId, runId: "r1", threadId: "t1", status: "running", trigger: "scheduled",
        startedAt: new Date().toISOString(), reading: null, errorCode: null, cappedReason: null, credits: 0,
      }),
    );
    await t.mutation(internal.futureTeller.onRunFinished, finished("r1", "completed", "A bright day ahead."));

    const mine = await alice.query(api.futureTeller.list, { paginationOpts: { numItems: 10, cursor: null } });
    expect(mine.page[0].reading).toBe("A bright day ahead.");
    expect(mine.page[0].status).toBe("completed");
    const theirs = await bob.query(api.futureTeller.list, { paginationOpts: { numItems: 10, cursor: null } });
    expect(theirs.page).toHaveLength(0);
    await expect(t.query(api.futureTeller.status, {})).rejects.toThrow(/Sign in/);
  });

  it("stores a failed run's code only, and ignores other agents' runs", async () => {
    const { t, aliceId } = await setup();
    await t.run((ctx) =>
      ctx.db.insert("future_readings", {
        userId: aliceId, runId: "r2", threadId: "t1", status: "running", trigger: "manual",
        startedAt: new Date().toISOString(), reading: null, errorCode: null, cappedReason: null, credits: 0,
      }),
    );
    await t.mutation(internal.futureTeller.onRunFinished, finished("r2", "failed", null));
    const row = await t.run((ctx) => ctx.db.query("future_readings").first());
    expect(row?.errorCode).toBe("out_of_credits");
    await expect(t.mutation(internal.futureTeller.onRunFinished, finished("other", "completed", "x"))).resolves.toBeNull();
  });

  it("starts no daily run for users who did not turn it on", async () => {
    const { t, alice } = await setup();
    await alice.mutation(api.futureTeller.setDaily, { enabled: false });
    await t.mutation(internal.futureTeller.startDaily, {});
    expect(await t.run((ctx) => ctx.db.query("future_readings").collect())).toHaveLength(0);
  });

  it("refuses a manual reading while one is still being written", async () => {
    const { t, alice, aliceId } = await setup();
    await t.run((ctx) =>
      ctx.db.insert("future_readings", {
        userId: aliceId, runId: "r3", threadId: "t", status: "running", trigger: "manual",
        startedAt: new Date().toISOString(), reading: null, errorCode: null, cappedReason: null, credits: 0,
      }),
    );
    await expect(alice.mutation(api.futureTeller.readNow, {})).rejects.toThrow(/still being written/);
  });
});

describe("daily reading rules", () => {
  const now = Date.parse("2026-12-19T14:00:00Z");
  it("skips a user with a reading going or one from the last 20 hours", () => {
    expect(shouldStartDailyReading({ latest: null, nowMs: now })).toBe(true);
    expect(shouldStartDailyReading({ latest: { status: "running", startedAt: "2026-12-17T00:00:00Z" }, nowMs: now })).toBe(false);
    expect(shouldStartDailyReading({ latest: { status: "completed", startedAt: "2026-12-19T01:00:00Z" }, nowMs: now })).toBe(false);
    expect(shouldStartDailyReading({ latest: { status: "failed", startedAt: "2026-12-18T14:00:00Z" }, nowMs: now })).toBe(true);
  });
  it("never shows developer messages, and has a fallback for unknown codes", () => {
    expect(friendlyReadingError("out_of_credits")).toMatch(/credits/);
    expect(friendlyReadingError("something_new")).toBe("Your reading didn't come through. Try again.");
  });
});
