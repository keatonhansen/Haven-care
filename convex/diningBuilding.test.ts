import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

async function setup(role: "admin" | "cna" = "admin") {
  const t = convexTest(schema, modules);
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "St. George", slug: "sg", isActive: true }));
  const otherId = await t.run((ctx) => ctx.db.insert("locations", { name: "Lehi", slug: "lehi", isActive: true }));
  const staff = t.withIdentity({ subject: "staff", name: "Ann Admin" });
  await staff.mutation(api.users.updateCurrentUser, {});
  const leadId = await t.run(async (ctx) => {
    const user = (await ctx.db.query("users").first())!;
    await ctx.db.patch(user._id, { role, locationId });
    return ctx.db.insert("leads", {
      firstName: "Lorraine", lastName: "Carlson", stage: "moved_in", locationId, createdBy: user._id, dietaryRestrictions: "Low sodium",
    });
  });
  return { t, staff, locationId, otherId, leadId };
}

describe("cycle menu", () => {
  it("needs re-approval after an edit", async () => {
    const { staff } = await setup();
    const today = "2026-10-25";
    let cycle = await staff.query(api.menuCycle.getCycle, { today });
    expect(cycle?.days).toHaveLength(21);
    expect(cycle?.stale).toBe(true);
    await expect(staff.mutation(api.menuCycle.recordApproval, { cycleStart: "2026-10-26", dietitianName: "Maria", approvedOn: "2026-10-20" })).rejects.toThrow(/Sunday/);
    await staff.mutation(api.menuCycle.recordApproval, { cycleStart: "2026-10-25", dietitianName: "Maria", approvedOn: "2026-10-20" });
    cycle = await staff.query(api.menuCycle.getCycle, { today });
    expect(cycle?.stale).toBe(false);
    expect(cycle?.todayIndex).toBe(0);
    await staff.mutation(api.menuCycle.saveDay, { day: 9, meal: "Dinner", items: [{ name: "Pot roast", type: "entree" }] });
    cycle = await staff.query(api.menuCycle.getCycle, { today });
    expect(cycle?.stale).toBe(true);
    expect(cycle?.days[9].meals.Dinner).toEqual([{ name: "Pot roast", type: "entree" }]);
    await expect(staff.mutation(api.menuCycle.saveDay, { day: 21, meal: "Dinner", items: [] })).rejects.toThrow(/3-week/);
  });

  it("only lets dining, nursing or leadership approve", async () => {
    const { staff } = await setup("cna");
    await expect(staff.mutation(api.menuCycle.recordApproval, { cycleStart: "2026-10-25", dietitianName: "Maria", approvedOn: "2026-10-20" })).rejects.toThrow(/Only/);
  });

  it("logs substitutions for the user's own community", async () => {
    const { staff, otherId } = await setup();
    await staff.mutation(api.menuCycle.addSubstitution, { date: "2026-10-24", meal: "Dinner", planned: "Salmon", served: "Cod" });
    await expect(staff.mutation(api.menuCycle.addSubstitution, { locationId: otherId, date: "2026-10-24", meal: "Dinner", planned: "A", served: "B" })).rejects.toThrow(/access/);
    const list = await staff.query(api.menuCycle.listSubstitutions, { today: "2026-10-25" });
    expect(list?.rows.map((r) => r.served)).toEqual(["Cod"]);
    const later = await staff.query(api.menuCycle.listSubstitutions, { today: "2027-03-01" });
    expect(later?.rows).toEqual([]); // past the 3-month window
  });
});

describe("dietitian consults", () => {
  it("lists therapeutic diets and clears once seen", async () => {
    const { staff, leadId } = await setup();
    const today = new Date().toISOString().slice(0, 10);
    let board = await staff.query(api.dietConsults.board, { today });
    expect(board?.rows.map((r) => r.status)).toEqual(["never"]);
    await staff.mutation(api.dietConsults.record, { leadId, consultDate: today, dietitianName: "Maria" });
    board = await staff.query(api.dietConsults.board, { today });
    expect(board?.rows[0]).toMatchObject({ status: "current", diet: "Low sodium" });
  });
});

describe("building safety", () => {
  it("requires an action for out-of-range hot water", async () => {
    const { staff } = await setup();
    const at = new Date().toISOString();
    await expect(staff.mutation(api.building.recordWaterTemp, { area: "Room 112", readingAt: at, tempF: 128 })).rejects.toThrow(/Describe/);
    expect(await staff.mutation(api.building.recordWaterTemp, { area: "Room 112", readingAt: at, tempF: 112 })).toEqual({ inRange: true });
  });

  it("requires notes on problems and limits inspections to leadership", async () => {
    const { staff } = await setup();
    const date = new Date().toISOString().slice(0, 10);
    await expect(staff.mutation(api.building.recordInspection, { inspectionDate: date, results: [{ key: "exits", ok: false }] })).rejects.toThrow(/Describe/);
    await staff.mutation(api.building.recordInspection, { inspectionDate: date, results: [{ key: "exits", ok: true }, { key: "bogus", ok: true }] });
    const list = await staff.query(api.building.listInspections, {});
    expect(list?.inspections[0].results).toEqual([{ key: "exits", ok: true }]);

    const { staff: cna } = await setup("cna");
    await expect(cna.mutation(api.building.recordInspection, { inspectionDate: date, results: [{ key: "exits", ok: true }] })).rejects.toThrow(/administrator/);
  });

  it("logs drills per community with each resident's evacuation", async () => {
    const { staff, leadId } = await setup();
    const date = new Date().toISOString().slice(0, 10);
    const base = { drillType: "fire" as const, drillDate: date, shift: "night" as const, conductedBy: "Ann" };
    await expect(staff.mutation(api.building.logDrill, { ...base, evacuations: [{ leadId, ability: "assisted" }] })).rejects.toThrow(/help/);
    await staff.mutation(api.building.logDrill, { ...base, evacuations: [{ leadId, ability: "assisted", note: "Walker" }] });
    const year = Number(date.slice(0, 4));
    const list = await staff.query(api.building.listDrills, { year });
    expect(list?.drills[0]).toMatchObject({ shift: "night", evacuations: [{ name: "Lorraine Carlson", ability: "assisted", note: "Walker" }] });
  });
});
