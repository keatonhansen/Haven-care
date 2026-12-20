import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { noticeDaysLeft, noticeError } from "./availabilityLogic";

describe("notice rules", () => {
  it("validates dates and order", () => {
    expect(noticeError("2026-10-01", "2026-10-31")).toBeNull();
    expect(noticeError("2026-10-01", "2026-10-01")).toBeNull();
    expect(noticeError("2026-10-10", "2026-10-01")).toMatch(/before/);
    expect(noticeError("10/1/2026", "2026-10-31")).toMatch(/valid/);
  });

  it("counts days left, including past dates", () => {
    expect(noticeDaysLeft(undefined, "2026-10-26")).toBeNull();
    expect(noticeDaysLeft("2026-11-25", "2026-10-26")).toBe(30);
    expect(noticeDaysLeft("2026-10-24", "2026-10-26")).toBe(-2);
  });
});

async function setup() {
  const t = convexTest(schema, modules);
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "St. George", slug: "sg", isActive: true }));
  const ann = t.withIdentity({ subject: "ann", name: "Ann" });
  await ann.mutation(api.users.updateCurrentUser, {});
  const ids = await t.run(async (ctx) => {
    const u = (await ctx.db.query("users").first())!;
    await ctx.db.patch(u._id, { role: "admin", locationId });
    const resident = await ctx.db.insert("leads", { firstName: "Rose", lastName: "Hill", stage: "moved_in", locationId, createdBy: u._id });
    const prospect = await ctx.db.insert("leads", { firstName: "Paul", lastName: "Ames", stage: "approved", locationId, createdBy: u._id });
    const room = await ctx.db.insert("rooms", { roomNumber: "12", roomType: "studio", status: "occupied", currentLeadId: resident, locationId });
    return { userId: u._id, resident, prospect, room };
  });
  return { t, ann, locationId, ...ids };
}

describe("move-out notices", () => {
  it("records a notice, tells leasing staff about matches and shows next in line", async () => {
    const { t, ann, locationId, room, prospect, resident } = await setup();
    await ann.mutation(api.waitlist.add, { leadId: prospect, roomTypes: ["studio"], wings: [] });
    const res = await ann.mutation(api.rooms.giveNotice, { roomId: room, noticeGivenOn: "2026-10-01", plannedMoveOut: "2026-10-31" });
    expect(res.matched).toBe(1);

    const board = (await ann.query(api.rooms.board, { locationId, today: "2026-10-26" }))!;
    const r = board.rooms.find((x) => x._id === room)!;
    expect(r).toMatchObject({ noticeDaysLeft: 5, nextInLine: "Paul Ames", matchCount: 1 });
    expect(board.onNotice).toBe(1);

    const wl = (await ann.query(api.waitlist.list, { locationId }))!;
    expect(wl.rows[0].upcomingRooms).toEqual([{ _id: room, roomNumber: "12", plannedMoveOut: "2026-10-31" }]);

    const state = await t.run(async (ctx) => ({
      notes: await ctx.db.query("notifications").collect(),
      acts: await ctx.db.query("activities").collect(),
    }));
    expect(state.notes[0].title).toMatch(/Apt 12 opens/);
    expect(state.acts.some((a) => a.leadId === resident && a.content.includes("Move-out notice"))).toBe(true);

    // Changing the dates doesn't notify again
    const again = await ann.mutation(api.rooms.giveNotice, { roomId: room, noticeGivenOn: "2026-10-01", plannedMoveOut: "2026-11-15" });
    expect(again.matched).toBe(0);
  });

  it("rejects notices on vacant apartments and bad dates", async () => {
    const { t, ann, room } = await setup();
    await expect(ann.mutation(api.rooms.giveNotice, { roomId: room, noticeGivenOn: "2026-10-20", plannedMoveOut: "2026-10-01" })).rejects.toThrow(/before/);
    await t.run((ctx) => ctx.db.patch(room, { status: "available", currentLeadId: undefined }));
    await expect(ann.mutation(api.rooms.giveNotice, { roomId: room, noticeGivenOn: "2026-10-01", plannedMoveOut: "2026-10-31" })).rejects.toThrow(/occupied/);
  });

  it("clears the notice when withdrawn or when the resident moves out", async () => {
    const { t, ann, room, resident } = await setup();
    await ann.mutation(api.rooms.giveNotice, { roomId: room, noticeGivenOn: "2026-10-01", plannedMoveOut: "2026-10-31" });
    await ann.mutation(api.rooms.withdrawNotice, { roomId: room });
    expect((await t.run((ctx) => ctx.db.get(room)))?.plannedMoveOut).toBeUndefined();

    await ann.mutation(api.rooms.giveNotice, { roomId: room, noticeGivenOn: "2026-10-01", plannedMoveOut: "2026-10-31" });
    // Re-saving the same resident keeps the notice
    await ann.mutation(api.rooms.setStatus, { roomId: room, status: "occupied", residentLeadId: resident });
    expect((await t.run((ctx) => ctx.db.get(room)))?.plannedMoveOut).toBe("2026-10-31");

    await ann.mutation(api.leads.updateStage, { id: resident, stage: "moved_out" });
    const after = await t.run((ctx) => ctx.db.get(room));
    expect(after).toMatchObject({ status: "maintenance" });
    expect(after?.plannedMoveOut).toBeUndefined();
  });
});
