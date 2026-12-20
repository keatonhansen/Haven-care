import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

const today = new Date().toISOString().slice(0, 10);
const later = "2099-01-01";

async function setup() {
  const t = convexTest(schema, modules);
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "St. George", slug: "sg", isActive: true }));
  const ann = t.withIdentity({ subject: "ann", name: "Ann" });
  const cna = t.withIdentity({ subject: "cna", name: "Cara" });
  await ann.mutation(api.users.updateCurrentUser, {});
  await cna.mutation(api.users.updateCurrentUser, {});
  const ids = await t.run(async (ctx) => {
    const users = await ctx.db.query("users").collect();
    const roles = { Ann: "admin", Cara: "cna" } as const;
    for (const u of users) await ctx.db.patch(u._id, { role: roles[u.name as keyof typeof roles], locationId });
    const createdBy = users[0]._id;
    const lead = (firstName: string) => ctx.db.insert("leads", { firstName, lastName: "Test", stage: "approved", locationId, createdBy });
    return {
      renee: await lead("Renee"),
      mark: await lead("Mark"),
      apt101: await ctx.db.insert("rooms", { roomNumber: "101", roomType: "private", wing: "AL", status: "available", locationId }),
      apt102: await ctx.db.insert("rooms", { roomNumber: "102", roomType: "studio", wing: "MC", status: "occupied", locationId }),
    };
  });
  return { t, ann, cna, locationId, ...ids };
}

describe("apartments and waitlist", () => {
  it("ranks the waitlist, matches vacancies and reorders", async () => {
    const { ann, cna, locationId, renee, mark } = await setup();
    await expect(cna.mutation(api.waitlist.add, { leadId: renee, roomTypes: [], wings: [] })).rejects.toThrow(/Only/);
    await ann.mutation(api.waitlist.add, { leadId: renee, roomTypes: ["studio"], wings: [] });
    await ann.mutation(api.waitlist.add, { leadId: mark, roomTypes: [], wings: ["AL"], depositCents: 50000, depositPaidOn: today });
    await expect(ann.mutation(api.waitlist.add, { leadId: mark, roomTypes: [], wings: [] })).rejects.toThrow(/Already/);

    let list = (await ann.query(api.waitlist.list, { locationId }))!;
    expect(list.rows.map((r) => [r.name, r.position, r.matchingRooms.length])).toEqual([["Renee Test", 1, 0], ["Mark Test", 2, 1]]);
    expect(list.depositsHeldCents).toBe(50000);

    await ann.mutation(api.waitlist.move, { id: list.rows[1]._id, dir: "up" });
    list = (await ann.query(api.waitlist.list, { locationId }))!;
    expect(list.rows[0].name).toBe("Mark Test");

    const board = (await ann.query(api.rooms.board, { locationId, today }))!;
    expect(board.counts).toMatchObject({ available: 1, occupied: 1 });
    expect(board.rooms.find((r) => r.roomNumber === "101")?.matchCount).toBe(1);
    expect(board.waitlistCount).toBe(2);
  });

  it("offers hold the apartment; declining releases it, move-in places them", async () => {
    const { t, ann, locationId, mark, apt101 } = await setup();
    const id = await ann.mutation(api.waitlist.add, { leadId: mark, roomTypes: [], wings: [] });
    await ann.mutation(api.waitlist.offer, { id, roomId: apt101, holdUntil: later });
    let room = await t.run((ctx) => ctx.db.get(apt101));
    expect(room).toMatchObject({ status: "reserved", holdLeadId: mark });
    await expect(ann.mutation(api.waitlist.remove, { id, reason: "x" })).rejects.toThrow(/declined/);

    await ann.mutation(api.waitlist.declineOffer, { id });
    room = await t.run((ctx) => ctx.db.get(apt101));
    expect(room?.status).toBe("available");
    expect((await ann.query(api.waitlist.forLead, { leadId: mark }))?.entry?.status).toBe("active");

    await ann.mutation(api.waitlist.offer, { id, roomId: apt101, holdUntil: later });
    await ann.mutation(api.leads.updateStage, { id: mark, stage: "moved_in" });
    room = await t.run((ctx) => ctx.db.get(apt101));
    expect(room).toMatchObject({ status: "occupied", currentLeadId: mark });
    expect(room?.holdLeadId).toBeUndefined();
    expect((await t.run((ctx) => ctx.db.get(id)))?.status).toBe("placed");

    await ann.mutation(api.leads.updateStage, { id: mark, stage: "moved_out" });
    room = await t.run((ctx) => ctx.db.get(apt101));
    expect(room).toMatchObject({ status: "maintenance", turnoverSince: today });
    expect(room?.currentLeadId).toBeUndefined();
    expect((await ann.query(api.waitlist.list, { locationId }))?.rows).toHaveLength(0);
  });

  it("alerts leasing staff when a matching apartment opens", async () => {
    const { t, ann, renee, apt102 } = await setup();
    await ann.mutation(api.waitlist.add, { leadId: renee, roomTypes: ["studio"], wings: [] });
    expect(await ann.mutation(api.rooms.setStatus, { roomId: apt102, status: "maintenance" })).toEqual({ matched: 0 });
    expect(await ann.mutation(api.rooms.setStatus, { roomId: apt102, status: "available" })).toEqual({ matched: 1 });
    const notes = await t.run((ctx) => ctx.db.query("notifications").collect());
    expect(notes.filter((n) => n.type === "waitlist_match")).toHaveLength(1);
    await expect(ann.mutation(api.rooms.setStatus, { roomId: apt102, status: "reserved" })).rejects.toThrow(/how long/);
  });
});
