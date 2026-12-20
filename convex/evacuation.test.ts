import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { compareRoster, staffNeeded, validateProfile, type RosterSortable } from "./evacuationLogic";

const row = (floor: string | null, unit: string | null, name = "A"): RosterSortable => ({ floor, wing: null, unit, assistance: null, name });

describe("evacuation rules", () => {
  it("sorts highest floor first, units in natural order, unknown floor last", () => {
    const rows = [row("1", "102"), row(null, "5"), row("2", "210"), row("2", "202"), row("10", "1001")];
    expect(rows.sort(compareRoster).map((r) => r.unit)).toEqual(["1001", "202", "210", "102", "5"]);
  });

  it("counts staff needed and validates needs", () => {
    expect(staffNeeded("independent")).toBe(0);
    expect(staffNeeded("one_assist")).toBe(1);
    expect(staffNeeded("carry")).toBe(2);
    expect(validateProfile({ needs: ["walker", "oxygen"] })).toBeNull();
    expect(validateProfile({ needs: ["jetpack"] })).toMatch(/Unknown/);
    expect(validateProfile({ needs: ["walker", "walker"] })).toMatch(/twice/);
    expect(validateProfile({ needs: [], notes: "x".repeat(301) })).toMatch(/300/);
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
    return { identity, userId: me!._id };
  };
  const nurse = await make("nurse", "nursing", locationId);
  const aide = await make("aide", "cna", locationId);
  const outsider = await make("out", "nursing", otherLocation);
  const resident = await t.run((ctx) =>
    ctx.db.insert("leads", {
      firstName: "Ruth", lastName: "Hale", stage: "moved_in", locationId, createdBy: nurse.userId,
      unitNumber: "204", advanceDirective: "dnr",
    }),
  );
  await t.run((ctx) => ctx.db.insert("rooms", { roomNumber: "204", floor: "2", roomType: "private", status: "occupied", currentLeadId: resident, locationId }));
  return { locationId, nurse, aide, outsider, resident };
}

describe("evacuation roster", () => {
  it("builds the roster live and lets nursing set needs", async () => {
    const t = convexTest(schema, modules);
    const { nurse, aide, resident } = await setup(t);
    const before = await aide.identity.query(api.evacuation.roster, {});
    expect(before!.rows[0]).toMatchObject({ name: "Ruth Hale", unit: "204", floor: "2", codeStatus: "dnr", assistance: null });
    expect(before!.canEdit).toBe(false);

    await nurse.identity.mutation(api.evacuation.saveProfile, { leadId: resident, assistance: "two_assist", needs: ["wheelchair", "oxygen"] });
    const after = await aide.identity.query(api.evacuation.roster, {});
    expect(after!.rows[0]).toMatchObject({ assistance: "two_assist", assistanceSource: "profile", needs: ["wheelchair", "oxygen"] });

    // Editing again updates the same record instead of adding another
    await nurse.identity.mutation(api.evacuation.saveProfile, { leadId: resident, assistance: "one_assist", needs: [] });
    const count = await t.run(async (ctx) => (await ctx.db.query("evacuation_profiles").collect()).length);
    expect(count).toBe(1);
  });

  it("blocks aides and other communities from changing needs", async () => {
    const t = convexTest(schema, modules);
    const { aide, outsider, resident } = await setup(t);
    await expect(aide.identity.mutation(api.evacuation.saveProfile, { leadId: resident, assistance: "independent", needs: [] })).rejects.toThrow(/nursing/);
    await expect(outsider.identity.mutation(api.evacuation.saveProfile, { leadId: resident, assistance: "independent", needs: [] })).rejects.toThrow(/access|isn't in your community/);
    const theirs = await outsider.identity.query(api.evacuation.roster, {});
    expect(theirs!.rows).toHaveLength(0);
  });

  it("falls back to the last drill and flags residents who are out", async () => {
    const t = convexTest(schema, modules);
    const { locationId, nurse, aide, resident } = await setup(t);
    await t.run(async (ctx) => {
      await ctx.db.insert("fire_drills", {
        drillType: "fire", drillDate: "2026-10-01", shift: "day", year: 2026, conductedBy: "Sam", createdBy: nurse.userId, locationId,
        evacuations: [{ leadId: resident, name: "Ruth Hale", ability: "unable" }],
      });
      await ctx.db.insert("resident_leaves", {
        locationId, leadId: resident, residentName: "Ruth Hale", kind: "hospital", reason: "Fall", outAt: "2026-11-10T10:00:00Z",
        status: "out", loggedById: nurse.userId, loggedByName: "nurse",
      });
    });
    const roster = await aide.identity.query(api.evacuation.roster, {});
    expect(roster!.rows[0]).toMatchObject({ assistance: "two_assist", assistanceSource: "drill", out: { kind: "hospital" } });
    expect(roster!.lastDrillOn).toBe("2026-10-01");
  });
});
