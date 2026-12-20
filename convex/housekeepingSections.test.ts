import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import {
  cleaningsPerWeek,
  dayWork,
  roomRanges,
  rotateZones,
  sectionLoads,
  suggestRooms,
  validatePlan,
} from "./housekeepingSectionsLogic";

describe("section planner logic", () => {
  it("counts weekly cleanings from a resident's plan", () => {
    expect(cleaningsPerWeek("daily", [])).toBe(7);
    expect(cleaningsPerWeek("twice_weekly", [1, 4])).toBe(2);
    expect(cleaningsPerWeek("weekly", [3, 3])).toBe(1);
  });

  it("splits apartments into contiguous, roughly even runs", () => {
    const rooms = ["101", "102", "103", "104", "105", "106"].map((roomNumber, i) => ({ roomNumber, weight: i < 2 ? 7 : 1 }));
    const split = suggestRooms(rooms, 2);
    // Two daily memory-care rooms (14) outweigh four weekly rooms (4), so the first section stays small
    expect(split.map((r) => r.section)).toEqual([0, 1, 1, 1, 1, 1]);
    const { loads } = sectionLoads(split, (n) => rooms.find((r) => r.roomNumber === n)!.weight, 2);
    expect(loads[0] + loads[1]).toBe(18);
    // Sections never go backwards along the hallway
    const even = suggestRooms(Array.from({ length: 12 }, (_, i) => ({ roomNumber: String(201 + i), weight: 1 })), 3);
    expect(even.map((r) => r.section)).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2]);
  });

  it("reports distance from an even split", () => {
    const { diffs } = sectionLoads([{ roomNumber: "1", section: 0 }, { roomNumber: "2", section: 0 }, { roomNumber: "3", section: 1 }], () => 2, 2);
    expect(diffs).toEqual([1, -1]);
  });

  it("hands an absent housekeeper's rooms and zones to the others", () => {
    const work = dayWork([["101", "102"], ["201"], ["301", "302", "303"]], [["Lobby"], ["Salon"], []], new Set([0]));
    expect(work[0].rooms).toEqual([]);
    expect(work[0].zones).toEqual([]);
    const covered = [...work[1].coverRooms, ...work[2].coverRooms].map((c) => c.item).sort();
    expect(covered).toEqual(["101", "102"]);
    // The lighter section takes both rooms since it stays lighter or equal
    expect(work[1].coverRooms.map((c) => c.item)).toEqual(["101", "102"]);
    expect([...work[1].coverZones, ...work[2].coverZones].map((z) => z.zone)).toEqual(["Lobby"]);
  });

  it("doesn't invent coverage when everyone is out", () => {
    const work = dayWork([["101"], ["201"]], [[], []], new Set([0, 1]));
    expect(work.every((w) => w.rooms.length === 0 && w.coverRooms.length === 0)).toBe(true);
  });

  it("writes compact apartment ranges", () => {
    expect(roomRanges(["104", "101", "102", "103", "110", "201A"])).toBe("101–104, 110, 201A");
    expect(roomRanges([])).toBe("none");
  });

  it("rotates zones to the next section", () => {
    expect(rotateZones([{ name: "Lobby", section: 2 }, { name: "Salon", section: 0 }], 3).map((z) => z.section)).toEqual([0, 1]);
  });

  it("rejects broken plans", () => {
    const base = { sections: [{ name: "" }, { name: "" }], rooms: [{ roomNumber: "101", section: 0 }], zones: [{ name: "Lobby", section: 1 }] };
    expect(validatePlan(base)).toBeNull();
    expect(validatePlan({ ...base, sections: [{ name: "" }] })).not.toBeNull();
    expect(validatePlan({ ...base, rooms: [...base.rooms, { roomNumber: "101", section: 1 }] })).toMatch(/twice/);
    expect(validatePlan({ ...base, rooms: [{ roomNumber: "101", section: 2 }] })).not.toBeNull();
    expect(validatePlan({ ...base, zones: [...base.zones, { name: "lobby", section: 0 }] })).toMatch(/already/);
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const otherLocation = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, role: "housekeeper" | "driver" | "admin", loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return { identity, userId: me!._id };
  };
  const housekeeper = await make("hk", "housekeeper", locationId);
  const driver = await make("drv", "driver", locationId);
  const outsider = await make("out", "housekeeper", otherLocation);
  await t.run(async (ctx) => {
    await ctx.db.insert("rooms", { roomNumber: "101", roomType: "private", status: "occupied", locationId });
    await ctx.db.insert("rooms", { roomNumber: "102", roomType: "private", status: "available", locationId });
    await ctx.db.insert("leads", {
      firstName: "Jane", lastName: "Doe", stage: "moved_in", unitNumber: "101", careLevel: "Memory Care",
      locationId, createdBy: housekeeper.userId,
    });
  });
  return { locationId, otherLocation, housekeeper, driver, outsider };
}

const plan = (locationId: Id<"locations">) => ({
  locationId,
  sections: [{ name: "Ana" }, { name: "Ben" }],
  rooms: [{ roomNumber: "101", section: 0 }, { roomNumber: "102", section: 1 }],
  zones: [{ name: "Lobby", section: 1 }],
});

describe("section planner", () => {
  it("lists real apartments weighted by the resident's plan, and saves the split", async () => {
    const t = convexTest(schema, modules);
    const { locationId, housekeeper } = await setup(t);
    const before = await housekeeper.identity.query(api.housekeepingSections.planner, {});
    expect(before?.plan).toBeNull();
    expect(before?.apartments.map((a) => [a.roomNumber, a.weight])).toEqual([["101", 7], ["102", 0]]);

    await housekeeper.identity.mutation(api.housekeepingSections.savePlan, plan(locationId));
    const after = await housekeeper.identity.query(api.housekeepingSections.planner, {});
    expect(after?.plan?.sections.map((s) => s.name)).toEqual(["Ana", "Ben"]);
    expect(after?.plan?.zones).toEqual([{ name: "Lobby", section: 1 }]);
  });

  it("only lets planners change sections, and only in their own community", async () => {
    const t = convexTest(schema, modules);
    const { locationId, driver, outsider } = await setup(t);
    await expect(driver.identity.mutation(api.housekeepingSections.savePlan, plan(locationId))).rejects.toThrow(/housekeeping leads/);
    await expect(outsider.identity.mutation(api.housekeepingSections.savePlan, plan(locationId))).rejects.toThrow(/access|isn't in your community/);
    // Linking a section to staff from another community is refused
    await expect(
      t.withIdentity({ subject: "hk" }).mutation(api.housekeepingSections.savePlan, {
        ...plan(locationId),
        sections: [{ name: "X", staffId: outsider.userId }, { name: "" }],
      }),
    ).rejects.toThrow(/this community/);
  });

  it("records absences and zone check-offs for the day", async () => {
    const t = convexTest(schema, modules);
    const { locationId, housekeeper, driver } = await setup(t);
    await housekeeper.identity.mutation(api.housekeepingSections.savePlan, plan(locationId));
    const today = new Date().toISOString().slice(0, 10);

    await housekeeper.identity.mutation(api.housekeepingSections.setAbsence, { locationId, date: today, section: 0, reason: "Sick" });
    await expect(housekeeper.identity.mutation(api.housekeepingSections.setAbsence, { locationId, date: today, section: 5, reason: "Sick" })).rejects.toThrow();
    let data = await housekeeper.identity.query(api.housekeepingSections.planner, {});
    expect(data?.plan?.absences).toEqual([{ date: today, section: 0, reason: "Sick" }]);
    await housekeeper.identity.mutation(api.housekeepingSections.setAbsence, { locationId, date: today, section: 0, reason: null });
    data = await housekeeper.identity.query(api.housekeepingSections.planner, {});
    expect(data?.plan?.absences).toEqual([]);

    // Any staff member can check off a zone; unknown zones are refused
    await driver.identity.mutation(api.housekeepingSections.markZone, { locationId, date: today, zone: "Lobby", done: true });
    await driver.identity.mutation(api.housekeepingSections.markZone, { locationId, date: today, zone: "Lobby", done: true });
    await expect(driver.identity.mutation(api.housekeepingSections.markZone, { locationId, date: today, zone: "Roof", done: true })).rejects.toThrow();
    expect(await housekeeper.identity.query(api.housekeepingSections.zoneDay, { locationId, date: today })).toHaveLength(1);
    await driver.identity.mutation(api.housekeepingSections.markZone, { locationId, date: today, zone: "Lobby", done: false });
    expect(await housekeeper.identity.query(api.housekeepingSections.zoneDay, { locationId, date: today })).toHaveLength(0);
  });
});
