import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { checkInspection, dueState, nextDueFor } from "./kitchenInspectionLogic";

describe("kitchen inspection rules", () => {
  it("works out the next due date and state", () => {
    expect(nextDueFor("hood_cleaning", "2026-06-01")).toBe("2026-11-28");
    expect(nextDueFor("hood_cleaning", "2026-06-01", "2026-12-01")).toBe("2026-12-01");
    expect(dueState(null, "2026-12-16")).toBe("never");
    expect(dueState("2026-12-15", "2026-12-16")).toBe("overdue");
    expect(dueState("2027-01-10", "2026-12-16")).toBe("due_soon");
    expect(dueState("2027-06-10", "2026-12-16")).toBe("ok");
  });

  it("requires findings when not a clean pass", () => {
    expect(checkInspection({ date: "2026-12-01", result: "fail", findings: [] })).toMatch(/found/);
    expect(checkInspection({ date: "2026-12-01", result: "pass", findings: [{ text: " ", critical: false }] })).toMatch(/description/);
    expect(checkInspection({ date: "2026-12-01", result: "pass", findings: [], nextDue: "2026-11-01" })).toMatch(/after/);
    expect(checkInspection({ date: "2026-12-01", result: "pass_with_findings", findings: [{ text: "Hand sink blocked", critical: false }] })).toBeNull();
  });
});

async function setup() {
  const t = convexTest(schema, modules);
  const [home, other] = await t.run(async (ctx) => [
    await ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }),
    await ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }),
  ]);
  const make = async (subject: string, role: "dining" | "cna", loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return identity;
  };
  return { t, chef: await make("chef", "dining", home), cna: await make("cna", "cna", home), outsider: await make("out", "dining", other) };
}

describe("kitchen inspections", () => {
  it("tracks findings until corrected and shows what's due", async () => {
    const s = await setup();
    const id = await s.chef.mutation(api.kitchenInspections.record, {
      type: "health_department", date: "2026-12-01", result: "pass_with_findings", score: 92,
      findings: [{ text: "Cold-holding 44°F", critical: true }, { text: "Missing thermometer", critical: false }],
    });
    let view = await s.cna.query(api.kitchenInspections.overview, { today: "2026-12-16" });
    expect(view?.canEdit).toBe(false);
    expect(view?.openFindings.map((f) => f.text)).toEqual(["Cold-holding 44°F", "Missing thermometer"]);
    expect(view?.types.find((x) => x.key === "health_department")).toMatchObject({ state: "ok", nextDue: "2027-12-01" });
    expect(view?.types.find((x) => x.key === "hood_cleaning")?.state).toBe("never");

    await expect(s.cna.mutation(api.kitchenInspections.correctFinding, { id, index: 0, note: "Fixed", date: "2026-12-02" })).rejects.toThrow(/Only dining/);
    await expect(s.outsider.mutation(api.kitchenInspections.correctFinding, { id, index: 0, note: "Fixed", date: "2026-12-02" })).rejects.toThrow(/not found/);
    await s.chef.mutation(api.kitchenInspections.correctFinding, { id, index: 0, note: "New thermostat", date: "2026-12-02" });
    view = await s.chef.query(api.kitchenInspections.overview, { today: "2026-12-16" });
    expect(view?.openFindings.map((f) => f.text)).toEqual(["Missing thermometer"]);
    expect(view?.history[0].openFindings).toBe(1);
    expect((await s.outsider.query(api.kitchenInspections.overview, { today: "2026-12-16" }))?.history).toHaveLength(0);
  });
});
