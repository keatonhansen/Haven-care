import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { defaultFrequency, defaultPlan, isCleaningDue, validateDays, weekdayOf } from "./housekeepingLogic";

describe("housekeeping logic", () => {
  it("cleans higher-acuity care levels more often", () => {
    expect(defaultFrequency("Memory Care")).toBe("daily");
    expect(defaultFrequency("Independent Living")).toBe("weekly");
    expect(defaultFrequency("Assisted Living")).toBe("twice_weekly");
    expect(defaultFrequency(undefined)).toBe("twice_weekly");
  });

  it("gives twice-weekly plans two distinct weekdays and is due only on those days", () => {
    for (const seed of ["a", "abc", "k57x", "zzzz", "resident-9"]) {
      const plan = defaultPlan(seed, "Assisted Living");
      expect(plan.cleaningDays).toHaveLength(2);
      expect(plan.cleaningDays.every((d) => d >= 1 && d <= 5)).toBe(true);
      const due = [0, 1, 2, 3, 4, 5, 6].filter((d) => isCleaningDue(plan, d));
      expect(due).toEqual(plan.cleaningDays);
    }
  });

  it("reads weekdays from calendar days regardless of timezone", () => {
    expect(weekdayOf("2026-10-25")).toBe(0); // Sunday
    expect(weekdayOf("2026-10-26")).toBe(1);
    expect(() => weekdayOf("10/25/2026")).toThrow();
  });

  it("validates day counts per frequency", () => {
    expect(validateDays("weekly", [2])).toBeNull();
    expect(validateDays("weekly", [2, 3])).not.toBeNull();
    expect(validateDays("twice_weekly", [1, 1])).not.toBeNull();
    expect(validateDays("twice_weekly", [1, 7])).not.toBeNull();
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const make = async (subject: string, role: "housekeeper" | "driver" | undefined, loc?: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, ...(loc ? { locationId: loc } : {}) }));
    return { identity, userId: me!._id };
  };
  const housekeeper = await make("hk", "housekeeper", locationId);
  const leadId = await t.run((ctx) =>
    ctx.db.insert("leads", {
      firstName: "Jane", lastName: "Doe", stage: "moved_in", unitNumber: "104", careLevel: "Memory Care",
      laundryService: true, locationId, createdBy: housekeeper.userId,
    }),
  );
  return { locationId, housekeeper, leadId, make };
}

const MONDAY = "2026-10-26";

describe("housekeeping board", () => {
  it("shows a daily room as due, records done, and replaces the mark on re-entry", async () => {
    const t = convexTest(schema, modules);
    const { housekeeper, leadId } = await setup(t);
    const [row] = await housekeeper.identity.query(api.housekeeping.board, { date: MONDAY });
    expect(row.cleaningDue).toBe(true);
    expect(row.cleaning).toBeNull();

    await housekeeper.identity.mutation(api.housekeeping.markTask, { leadId, date: MONDAY, kind: "cleaning", status: "done" });
    await expect(
      housekeeper.identity.mutation(api.housekeeping.markTask, { leadId, date: MONDAY, kind: "cleaning", status: "skipped" }),
    ).rejects.toThrow();
    await housekeeper.identity.mutation(api.housekeeping.markTask, {
      leadId, date: MONDAY, kind: "cleaning", status: "skipped", skipReason: "Resident declined",
    });

    const [after] = await housekeeper.identity.query(api.housekeeping.board, { date: MONDAY });
    expect(after.cleaning?.status).toBe("skipped");
    const logs = await t.run((ctx) => ctx.db.query("housekeeping_logs").collect());
    expect(logs).toHaveLength(1);
  });

  it("uses a saved plan for cleaning days and laundry, and syncs the laundry flag", async () => {
    const t = convexTest(schema, modules);
    const { housekeeper, leadId } = await setup(t);
    await housekeeper.identity.mutation(api.housekeeping.setPlan, {
      leadId, frequency: "weekly", cleaningDays: [3], laundryService: true, laundryDay: 1,
    });
    const [monday] = await housekeeper.identity.query(api.housekeeping.board, { date: MONDAY });
    expect(monday.cleaningDue).toBe(false);
    expect(monday.laundryDue).toBe(true);

    await housekeeper.identity.mutation(api.housekeeping.setPlan, {
      leadId, frequency: "weekly", cleaningDays: [3], laundryService: false, laundryDay: 1,
    });
    const [again] = await housekeeper.identity.query(api.housekeeping.board, { date: MONDAY });
    expect(again.laundryDue).toBe(false);
    expect((await t.run((ctx) => ctx.db.get(leadId)))!.laundryService).toBe(false);
  });

  it("blocks other communities and roles that can't edit plans", async () => {
    const t = convexTest(schema, modules);
    const { leadId, make, locationId } = await setup(t);
    const otherLoc = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
    const outsider = await make("out", "housekeeper", otherLoc);
    const driver = await make("drv", "driver", locationId);

    expect(await outsider.identity.query(api.housekeeping.board, { date: MONDAY })).toHaveLength(0);
    await expect(
      outsider.identity.mutation(api.housekeeping.markTask, { leadId, date: MONDAY, kind: "cleaning", status: "done" }),
    ).rejects.toThrow();
    await expect(
      driver.identity.mutation(api.housekeeping.setPlan, {
        leadId, frequency: "daily", cleaningDays: [], laundryService: true, laundryDay: 1,
      }),
    ).rejects.toThrow();
  });
});
