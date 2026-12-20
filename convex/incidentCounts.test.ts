import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { countIncidentStatuses, UNRESOLVED } from "./incidentLogic.ts";

describe("countIncidentStatuses", () => {
  it("counts open and under review, and ignores closed", () => {
    expect(
      countIncidentStatuses([
        { status: "open" }, { status: "open" }, { status: "under_review" }, { status: "closed" },
      ]),
    ).toEqual({ open: 2, underReview: 1 });
  });

  it("is zero with no incidents", () => {
    expect(countIncidentStatuses([])).toEqual({ open: 0, underReview: 0 });
  });
});

async function setup() {
  const t = convexTest(schema, modules);
  const [sg, lehi] = await t.run(async (ctx) => [
    await ctx.db.insert("locations", { name: "St. George", slug: "sg", isActive: true }),
    await ctx.db.insert("locations", { name: "Lehi", slug: "lehi", isActive: true }),
  ]);
  const boss = t.withIdentity({ subject: "boss", name: "Boss" });
  const nurse = t.withIdentity({ subject: "nurse", name: "Nina" });
  await boss.mutation(api.users.updateCurrentUser, {});
  await nurse.mutation(api.users.updateCurrentUser, {});
  await t.run(async (ctx) => {
    const users = await ctx.db.query("users").collect();
    const bossId = users.find((u) => u.name === "Boss")!._id;
    await ctx.db.patch(bossId, { role: "corporate" });
    await ctx.db.patch(users.find((u) => u.name === "Nina")!._id, { role: "nursing", locationId: sg });
    const incident = (status: "open" | "under_review" | "closed", severity: "low" | "moderate" | "high", locationId: typeof sg) =>
      ctx.db.insert("incidents", {
        incidentType: "fall", severity, status, locationId, incidentDate: "2026-12-10", description: "x", createdBy: bossId,
      });
    // Matches the live St. George data: 2 open, 1 under review, 1 closed (only one is high severity)
    await incident("open", "low", sg);
    await incident("open", "high", sg);
    await incident("under_review", "moderate", sg);
    await incident("closed", "moderate", sg);
    // Another community's open incident
    await incident("open", "high", lehi);
  });
  return { t, boss, nurse, sg };
}

describe("incident counts shared by the dashboard and Incidents page", () => {
  it("returns 2 open and 1 under review, the numbers the Incidents page shows", async () => {
    const { nurse } = await setup();
    expect(await nurse.query(api.incidents.statusCounts, {})).toEqual({ open: 2, underReview: 1 });
  });

  it("agrees with the incident list the dashboard chip opens", async () => {
    const { nurse } = await setup();
    const counts = await nurse.query(api.incidents.statusCounts, {});
    const linked = await nurse.query(api.incidents.list, { status: UNRESOLVED });
    expect(linked).toHaveLength(counts.open + counts.underReview);
    expect(linked.every((i) => i.status !== "closed")).toBe(true);
  });

  it("covers every community for corporate and narrows to one when picked", async () => {
    const { boss, sg } = await setup();
    expect(await boss.query(api.incidents.statusCounts, {})).toEqual({ open: 3, underReview: 1 });
    expect(await boss.query(api.incidents.statusCounts, { locationId: sg })).toEqual({ open: 2, underReview: 1 });
  });

  it("returns zero for signed-out callers", async () => {
    const { t } = await setup();
    expect(await t.query(api.incidents.statusCounts, {})).toEqual({ open: 0, underReview: 0 });
  });
});
