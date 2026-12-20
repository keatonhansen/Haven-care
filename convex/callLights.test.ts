import { staffTest as convexTest } from "./staff.testkit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { durationLabel, shiftOfHour, summarize, validatePastCall, waitSeconds } from "./callLightLogic";

const NOW = Date.parse("2026-11-11T18:00:00.000Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();

describe("call light rules", () => {
  it("measures and labels waits", () => {
    expect(waitSeconds("2026-11-11T10:00:00Z", "2026-11-11T10:04:30Z")).toBe(270);
    expect(waitSeconds("2026-11-11T10:05:00Z", "2026-11-11T10:00:00Z")).toBe(0);
    expect(durationLabel(45)).toBe("45s");
    expect(durationLabel(270)).toBe("4m 30s");
    expect(durationLabel(600)).toBe("10m");
    expect(durationLabel(3900)).toBe("1h 5m");
  });

  it("checks calls entered after the fact", () => {
    expect(validatePastCall(ago(30), ago(25), NOW)).toBeNull();
    expect(validatePastCall(ago(30), ago(35), NOW)).toMatch(/after it started/);
    expect(validatePastCall(ago(5), new Date(NOW + 10 * 60_000).toISOString(), NOW)).toMatch(/future/);
    expect(validatePastCall(ago(300), ago(10), NOW)).toMatch(/longer than 4 hours/);
    expect(validatePastCall(ago(60 * 24 * 40), ago(60 * 24 * 40 - 3), NOW)).toMatch(/last 31 days/);
    expect(validatePastCall("nope", ago(1), NOW)).toMatch(/Enter when/);
  });

  it("splits the day into shifts", () => {
    expect(shiftOfHour(6)).toBe("day");
    expect(shiftOfHour(13)).toBe("day");
    expect(shiftOfHour(14)).toBe("evening");
    expect(shiftOfHour(22)).toBe("night");
    expect(shiftOfHour(3)).toBe("night");
  });

  it("summarizes response times against the goal", () => {
    const hourOf = (iso: string) => new Date(iso).getUTCHours();
    const rows = [
      { calledAt: "2026-11-10T08:00:00Z", responseSeconds: 120, leadId: "a", residentName: "Jane", answeredByName: "Kim" },
      { calledAt: "2026-11-10T09:00:00Z", responseSeconds: 240, leadId: "a", residentName: "Jane", answeredByName: "Kim" },
      { calledAt: "2026-11-10T23:00:00Z", responseSeconds: 900, residentName: "Room 4", answeredByName: "Lee" },
    ];
    const s = summarize(rows, 5, hourOf);
    expect(s.count).toBe(3);
    expect(s.avgSeconds).toBe(420);
    expect(s.medianSeconds).toBe(240);
    expect(s.longestSeconds).toBe(900);
    expect(s.withinGoal).toBe(2);
    expect(s.withinGoalPct).toBe(67);
    expect(s.byShift.find((b) => b.shift === "night")).toMatchObject({ count: 1, withinGoal: 0 });
    expect(s.byHour[8].count).toBe(1);
    expect(s.byResident[0]).toMatchObject({ name: "Jane", leadId: "a", count: 2, avgSeconds: 180 });
    expect(s.byResident[1]).toMatchObject({ name: "Room 4", leadId: undefined });
    expect(s.byStaff[0]).toMatchObject({ name: "Kim", count: 2 });
    expect(summarize([], 5, hourOf)).toMatchObject({ count: 0, withinGoalPct: 0, longestSeconds: 0 });
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const otherLocation = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, role: "nursing" | "cna", loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return identity;
  };
  const nurse = await make("nurse", "nursing", locationId);
  const aide = await make("aide", "cna", locationId);
  const outsider = await make("out", "cna", otherLocation);
  const leadId = await t.run(async (ctx) => {
    const creator = (await ctx.db.query("users").first())!._id;
    return ctx.db.insert("leads", { firstName: "Jane", lastName: "Doe", stage: "moved_in", locationId, unitNumber: "12", createdBy: creator });
  });
  return { locationId, nurse, aide, outsider, leadId };
}

describe("call lights", () => {
  afterEach(() => vi.useRealTimers());

  it("times a call from light on to answered", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    const t = convexTest(schema, modules);
    const { locationId, aide, outsider, leadId } = await setup(t);

    const id = await aide.mutation(api.callLights.start, { locationId, leadId, source: "pendant" });
    await expect(aide.mutation(api.callLights.start, { locationId, leadId, source: "room" })).rejects.toThrow(/already has a call/);
    await expect(outsider.mutation(api.callLights.start, { locationId, leadId, source: "room" })).rejects.toThrow(/access|isn't in your community/);
    await expect(outsider.mutation(api.callLights.answer, { id })).rejects.toThrow(/access|isn't in your community/);

    let board = await aide.query(api.callLights.board, { locationId });
    expect(board?.open).toHaveLength(1);
    expect(board?.open[0]).toMatchObject({ residentName: "Jane Doe", room: "12" });

    vi.setSystemTime(NOW + 195_000);
    const res = await aide.mutation(api.callLights.answer, { id, reason: "toileting" });
    expect(res).toEqual({ responseSeconds: 195, alreadyAnswered: false });
    // A second device tapping "answered" doesn't reset the time.
    vi.setSystemTime(NOW + 400_000);
    expect(await aide.mutation(api.callLights.answer, { id })).toEqual({ responseSeconds: 195, alreadyAnswered: true });

    board = await aide.query(api.callLights.board, { locationId });
    expect(board?.open).toHaveLength(0);
    expect(board?.answered[0]).toMatchObject({ answeredByName: "aide", reason: "toileting" });
    expect(board?.canManage).toBe(false);
  });

  it("logs past calls by room and builds the report", async () => {
    const t = convexTest(schema, modules);
    const { locationId, aide, nurse } = await setup(t);
    const now = Date.now();
    const iso = (minAgo: number) => new Date(now - minAgo * 60_000).toISOString();

    await expect(aide.mutation(api.callLights.logPast, { locationId, source: "room", calledAt: iso(20), answeredAt: iso(15) })).rejects.toThrow(/room number/);
    await expect(aide.mutation(api.callLights.logPast, { locationId, room: "4", source: "room", calledAt: iso(20), answeredAt: iso(25) })).rejects.toThrow(/after it started/);
    await aide.mutation(api.callLights.logPast, { locationId, room: "4", source: "bathroom", calledAt: iso(20), answeredAt: iso(12) });
    // Open calls don't count toward response times.
    await aide.mutation(api.callLights.start, { locationId, room: "7", source: "room" });

    const report = await nurse.query(api.callLights.report, { locationId, startIso: iso(60), endIso: iso(-1) });
    expect(report?.rows).toHaveLength(1);
    expect(report?.rows[0]).toMatchObject({ residentName: "Room 4", responseSeconds: 480 });
    await expect(nurse.query(api.callLights.report, { locationId, startIso: iso(60 * 24 * 40), endIso: iso(0) })).rejects.toThrow(/at most/);

    const history = await nurse.query(api.callLights.history, { locationId, startIso: iso(60), endIso: iso(-1), paginationOpts: { numItems: 10, cursor: null } });
    expect(history.page).toHaveLength(2);
  });

  it("lets staff clear their own mistaken call but only managers delete answered ones", async () => {
    const t = convexTest(schema, modules);
    const { locationId, aide, nurse } = await setup(t);
    const mistaken = await aide.mutation(api.callLights.start, { locationId, room: "3", source: "pull_cord" });
    await aide.mutation(api.callLights.remove, { id: mistaken });

    const id = await aide.mutation(api.callLights.start, { locationId, room: "3", source: "room" });
    await aide.mutation(api.callLights.answer, { id });
    await expect(aide.mutation(api.callLights.remove, { id })).rejects.toThrow(/Only nursing/);
    await nurse.mutation(api.callLights.remove, { id });
    const board = await nurse.query(api.callLights.board, { locationId });
    expect(board?.open).toHaveLength(0);
    expect(board?.answered).toHaveLength(0);
    expect(board?.canManage).toBe(true);
  });
});
