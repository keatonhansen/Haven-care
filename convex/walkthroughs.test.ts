import { staffTest as convexTest } from "./staff.testkit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { checkResults, periodStart, periodsBetween, walkerStatus } from "./walkthroughLogic";

// 2026-12-14 is a Monday
describe("walk periods", () => {
  it("maps Mon–Thu to Monday and Fri–Sun to Friday", () => {
    expect(periodStart("2026-12-14")).toBe("2026-12-14");
    expect(periodStart("2026-12-17")).toBe("2026-12-14");
    expect(periodStart("2026-12-18")).toBe("2026-12-18");
    expect(periodStart("2026-12-20")).toBe("2026-12-18");
    expect(periodStart("2026-12-21")).toBe("2026-12-21");
  });

  it("lists periods in a range", () => {
    expect(periodsBetween("2026-12-14", "2026-12-21")).toEqual(["2026-12-14", "2026-12-18", "2026-12-21"]);
    expect(periodsBetween("2026-12-15", "2026-12-19")).toEqual(["2026-12-18"]);
  });

  it("counts a late walk for its period and lists missed ones", () => {
    const walks = [
      { walker: "ed" as const, walkDate: "2026-12-04" }, // Fri
      { walker: "ed" as const, walkDate: "2026-12-09" }, // Wed, late Monday walk
      { walker: "maintenance" as const, walkDate: "2026-12-14" },
    ];
    const ed = walkerStatus("ed", walks, "2026-12-15");
    expect(ed).toMatchObject({ periodStart: "2026-12-14", periodLabel: "Monday", doneThisPeriod: false, lastWalkDate: "2026-12-09" });
    expect(ed.missed).toEqual(["2026-12-11"]);
    expect(walkerStatus("maintenance", walks, "2026-12-15")).toMatchObject({ doneThisPeriod: true, missed: [] });
  });

  it("doesn't flag missed walks before the first one on file", () => {
    expect(walkerStatus("ed", [], "2026-12-15")).toMatchObject({ missed: [], lastWalkDate: null, doneThisPeriod: false });
  });

  it("requires a note on every problem", () => {
    expect(checkResults([])).toMatch(/at least one/);
    expect(checkResults([{ key: "nope", status: "ok" }])).toMatch(/Unknown/);
    expect(checkResults([{ key: "halls_light", status: "issue" }])).toMatch(/Describe/);
    expect(checkResults([{ key: "halls_light", status: "ok" }, { key: "halls_light", status: "na" }])).toMatch(/twice/);
    expect(checkResults([{ key: "halls_light", status: "issue", note: "Out by 114" }])).toBeNull();
  });
});

async function setup() {
  const t = convexTest(schema, modules);
  const [home, other] = await t.run(async (ctx) => [
    await ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }),
    await ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }),
  ]);
  const make = async (subject: string, role: "maintenance" | "cna" | "admin" | "front_desk", loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return { identity, id: me!._id };
  };
  return {
    t, home,
    tech: await make("tech", "maintenance", home),
    admin: await make("ed", "admin", home),
    cna: await make("cna", "cna", home),
    desk: await make("desk", "front_desk", home),
    outsider: await make("out", "maintenance", other),
  };
}

describe("walkthroughs", () => {
  afterEach(() => { vi.useRealTimers(); });

  it("saves a walk, turns a problem into a work order and alerts the other staff", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T17:00:00Z"));
    const s = await setup();
    const res = await s.tech.identity.mutation(api.walkthroughs.record, {
      walker: "maintenance", walkDate: "2026-12-14",
      results: [
        { key: "halls_light", status: "issue", note: "Out by room 114", workOrder: "urgent" },
        { key: "fire_ext", status: "ok" },
        { key: "mech_gen", status: "issue", note: "Low fuel" },
      ],
    });
    expect(res).toMatchObject({ issueCount: 2, workOrders: 1 });

    const orders = await s.t.run((ctx) => ctx.db.query("work_orders").collect());
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ priority: "urgent", locationId: s.home, location: "Hallways & stairs", description: "All lights working: Out by room 114" });
    const notes = await s.t.run((ctx) => ctx.db.query("notifications").collect());
    expect(notes.map((n) => n.userId)).toEqual([s.admin.id]);

    const view = await s.desk.identity.query(api.walkthroughs.overview, { today: "2026-12-15" });
    expect(view).toMatchObject({ allowed: true, canEdit: false });
    if (!view?.allowed) throw new Error("expected access");
    expect(view.statuses.find((x) => x.walker === "maintenance")?.doneThisPeriod).toBe(true);
    expect(view.statuses.find((x) => x.walker === "ed")?.doneThisPeriod).toBe(false);

    const detail = await s.desk.identity.query(api.walkthroughs.get, { id: res.id });
    expect(detail?.results.find((r) => r.key === "halls_light")?.workOrder?.status).toBe("open");
  });

  it("keeps walks to staff with access at the same community", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T17:00:00Z"));
    const s = await setup();
    const walk = { walker: "ed" as const, walkDate: "2026-12-14", results: [{ key: "fire_ext", status: "ok" as const }] };
    await expect(s.cna.identity.mutation(api.walkthroughs.record, walk)).rejects.toThrow(/maintenance director/);
    expect(await s.cna.identity.query(api.walkthroughs.overview, { today: "2026-12-14" })).toMatchObject({ allowed: false });

    const { id } = await s.admin.identity.mutation(api.walkthroughs.record, walk);
    expect(await s.outsider.identity.query(api.walkthroughs.get, { id })).toBeNull();
    expect(await s.outsider.identity.query(api.walkthroughs.get, { id: "not-an-id" })).toBeNull();
    await expect(s.outsider.identity.mutation(api.walkthroughs.record, { ...walk, locationId: s.home })).rejects.toThrow(/community/);
  });

  it("rejects future and stale dates and work orders on OK items", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T17:00:00Z"));
    const s = await setup();
    const base = { walker: "maintenance" as const, results: [{ key: "fire_ext", status: "ok" as const }] };
    await expect(s.tech.identity.mutation(api.walkthroughs.record, { ...base, walkDate: "2026-12-20" })).rejects.toThrow(/future/);
    await expect(s.tech.identity.mutation(api.walkthroughs.record, { ...base, walkDate: "2026-11-01" })).rejects.toThrow(/two weeks/);
    await expect(s.tech.identity.mutation(api.walkthroughs.record, {
      ...base, walkDate: "2026-12-14", results: [{ key: "fire_ext", status: "ok", workOrder: "normal" }],
    })).rejects.toThrow(/Only problems/);
  });
});
