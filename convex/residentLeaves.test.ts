import { staffTest as convexTest } from "./staff.testkit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

type Role = "admin" | "cna" | "nursing" | "sales" | "front_desk";

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const locationId = await ctx.db.insert("locations", { name: "A", slug: "a", isActive: true });
    const otherId = await ctx.db.insert("locations", { name: "B", slug: "b", isActive: true });
    const creator = await ctx.db.insert("users", { tokenIdentifier: "seed" });
    const leadId = await ctx.db.insert("leads", { firstName: "Ruth", lastName: "Hale", stage: "moved_in", locationId, unitNumber: "104", createdBy: creator });
    const otherLead = await ctx.db.insert("leads", { firstName: "Bo", lastName: "Lee", stage: "moved_in", locationId: otherId, createdBy: creator });
    const roomId = await ctx.db.insert("rooms", { locationId, roomNumber: "104", roomType: "private", status: "occupied", currentLeadId: leadId });
    return { locationId, otherId, leadId, otherLead, roomId };
  });
  const as = async (role: Role, locationId = ids.locationId) => {
    const user = t.withIdentity({ subject: `u-${role}-${locationId}`, name: `The ${role}` });
    await user.mutation(api.users.updateCurrentUser, {});
    await t.run(async (ctx) => {
      const u = await ctx.db.query("users").withIndex("by_token", (q) => q.eq("tokenIdentifier", `https://convex.test|u-${role}-${locationId}`)).unique();
      await ctx.db.patch(u!._id, { role, locationId });
      // Security milestone: med and resident functions need an unlocked, MFA-verified session
      { const now = Date.now(); await ctx.db.insert("staff_sessions", { userId: u!._id, startedAt: now, lastActivityAt: now, mfaVerifiedAt: now }); }
    });
    return user;
  };
  return { t, as, ...ids };
}

const transfer = { kind: "hospital" as const, reason: "Fall with hip pain", destination: "St. Mark's" };

afterEach(() => {
  vi.useRealTimers();
});

describe("hospital stays and leaves", () => {
  it("marks a resident out, shows them away on the apartment board, then brings them back", async () => {
    const { as, leadId } = await setup();
    const cna = await as("cna");
    const leaveId = await cna.mutation(api.residentLeaves.create, { ...transfer, leadId, outAt: hoursAgo(5) });

    const overview = await cna.query(api.residentLeaves.overview, { nowIso: new Date().toISOString() });
    expect(overview?.out).toHaveLength(1);
    expect(overview?.out[0]).toMatchObject({ residentName: "Ruth Hale", unitNumber: "104", loggedByName: "The cna" });

    const board = await cna.query(api.rooms.board, { today: "2026-11-10" });
    expect(board?.awayCount).toBe(1);
    expect(board?.rooms[0].away?.kind).toBe("hospital");

    await expect(cna.mutation(api.residentLeaves.create, { ...transfer, leadId, outAt: hoursAgo(1) })).rejects.toThrow(/already marked out/);

    await cna.mutation(api.residentLeaves.markReturned, { leaveId, returnedAt: hoursAgo(1) });
    const after = await cna.query(api.residentLeaves.overview, { nowIso: new Date().toISOString() });
    expect(after?.out).toHaveLength(0);
    expect(after?.followUp).toHaveLength(1);
    expect((await cna.query(api.rooms.board, { today: "2026-11-10" }))?.awayCount).toBe(0);
  });

  it("only clinical staff complete the return checklist, which then clears follow-up", async () => {
    const { as, leadId } = await setup();
    const desk = await as("front_desk");
    const leaveId = await desk.mutation(api.residentLeaves.create, { ...transfer, kind: "leave", leadId, outAt: hoursAgo(30) });
    await desk.mutation(api.residentLeaves.markReturned, { leaveId, returnedAt: hoursAgo(2) });
    const checks = { leaveId, reassessed: true, medsReconciled: true, familyNotifiedOnReturn: true };
    await expect(desk.mutation(api.residentLeaves.saveChecklist, checks)).rejects.toThrow(/Only nurses/);

    const nurse = await as("nursing");
    await nurse.mutation(api.residentLeaves.saveChecklist, checks);
    expect((await nurse.query(api.residentLeaves.overview, { nowIso: new Date().toISOString() }))?.followUp).toHaveLength(0);
  });

  it("rejects residents from another community and non-care roles", async () => {
    const { as, otherLead, leadId } = await setup();
    const nurse = await as("nursing");
    await expect(nurse.mutation(api.residentLeaves.create, { ...transfer, leadId: otherLead, outAt: hoursAgo(1) })).rejects.toThrow(/isn't at this community/);
    const sales = await as("sales");
    expect(await sales.query(api.residentLeaves.overview, { nowIso: new Date().toISOString() })).toBeNull();
    await expect(sales.mutation(api.residentLeaves.create, { ...transfer, leadId, outAt: hoursAgo(1) })).rejects.toThrow(/care staff/);
  });

  it("does not count med doses or flag missed care while the resident is out", async () => {
    // Freeze the clock so the care task exists before the shifts being checked
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-07T00:00:00.000Z"));
    const { t, as, leadId, locationId } = await setup();
    const nurse = await as("nursing");
    await t.run(async (ctx) => {
      const creator = (await ctx.db.query("users").first())!._id;
      await ctx.db.insert("medications", {
        leadId, name: "Lisinopril", dose: "10 mg", route: "oral", type: "scheduled", frequency: "twice daily", timeWindows: ["morning", "bedtime"], isActive: true,
      });
      await ctx.db.insert("care_tasks", { leadId, locationId, type: "dressing", label: "Dressing", shifts: ["day"], isActive: true, createdBy: creator });
    });
    vi.setSystemTime(new Date("2026-11-10T12:00:00.000Z"));
    // Out from 2026-11-09 06:00 to 18:00 UTC (offset 0): covers the morning dose and the day shift
    await t.run(async (ctx) => {
      const user = await ctx.db.query("users").withIndex("by_token", (q) => q.eq("tokenIdentifier", `https://convex.test|u-nursing-${locationId}`)).unique();
      await ctx.db.insert("resident_leaves", {
        locationId, leadId, residentName: "Ruth Hale", kind: "hospital", reason: "x", outAt: "2026-11-09T05:00:00.000Z",
        status: "returned", endedAt: "2026-11-09T18:00:00.000Z", loggedById: user!._id, loggedByName: "N",
      });
      // Three days passed on the frozen clock, so the old session timed out: sign in again
      const now = Date.now();
      await ctx.db.insert("staff_sessions", { userId: user!._id, startedAt: now, lastActivityAt: now, mfaVerifiedAt: now });
    });
    const pass = await nurse.query(api.medications.getMedPassAllResidents, { date: "2026-11-09", tzOffsetMinutes: 0 });
    expect(pass[0].totalDue).toBe(1);
    expect(pass[0].away?.kind).toBe("hospital");
    expect(pass[0].entries[0].windows.map((w) => w.away)).toEqual([true, false]);
    const summary = await nurse.query(api.medications.getDailyPassSummary, { date: "2026-11-09", tzOffsetMinutes: 0 });
    expect(summary.totalDue).toBe(1);

    const board = await nurse.query(api.careCharting.shiftBoard, { date: "2026-11-09", shift: "day", tzOffsetMinutes: 0 });
    expect(board[0].away).not.toBeNull();
    const missed = await nurse.query(api.careExceptions.recentExceptions, { today: "2026-11-09", tzOffsetMinutes: 0 });
    const dayRows = missed?.rows.filter((r) => r.shift === "day").map((r) => r.date);
    // Nov 8 day shift is still missed; Nov 9 (in hospital) is not
    expect(dayRows).toContain("2026-11-08");
    expect(dayRows).not.toContain("2026-11-09");
    vi.useRealTimers();
  });

  it("reports hospitalization rates and lets only nurses and leadership delete", async () => {
    const { as, leadId } = await setup();
    const cna = await as("cna");
    const leaveId = await cna.mutation(api.residentLeaves.create, { ...transfer, leadId, outAt: hoursAgo(2) });
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const trend = await cna.query(api.residentLeaves.trend, { today, tzOffsetMinutes: 0 });
    expect(trend?.totals.transfers).toBe(1);
    expect(trend?.census).toBe(1);

    await expect(cna.mutation(api.residentLeaves.remove, { leaveId })).rejects.toThrow(/Only nurses/);
    const admin = await as("admin");
    await admin.mutation(api.residentLeaves.remove, { leaveId });
    expect((await admin.query(api.residentLeaves.overview, { nowIso: now.toISOString() }))?.out).toHaveLength(0);
  });
});
