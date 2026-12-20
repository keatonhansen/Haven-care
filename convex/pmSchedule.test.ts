import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { PM_TASKS, taskStatus, validateCustomTask } from "./pmScheduleLogic";

describe("PM schedule rules", () => {
  it("has the full written schedule with unique keys", () => {
    // Every task from the uploaded maintenance desk file
    expect(PM_TASKS.length).toBe(79);
    expect(new Set(PM_TASKS.map((t) => t.key)).size).toBe(PM_TASKS.length);
  });

  it("works out overdue, due soon and on track", () => {
    expect(taskStatus({}, 30, null, "2026-06-15").level).toBe("never");
    expect(taskStatus({}, 30, "2026-05-01", "2026-06-15")).toMatchObject({ level: "overdue", daysLeft: -15, nextDue: "2026-05-31" });
    // 30-day tasks are "due soon" in the last 3 days
    expect(taskStatus({}, 30, "2026-05-19", "2026-06-15")).toMatchObject({ level: "soon", daysLeft: 3 });
    expect(taskStatus({}, 30, "2026-05-18", "2026-06-15").level).toBe("soon");
    expect(taskStatus({}, 30, "2026-06-01", "2026-06-15")).toMatchObject({ level: "ok", daysLeft: 16 });
    // A daily task done today is on track; done yesterday it's due today
    expect(taskStatus({}, 1, "2026-06-15", "2026-06-15")).toMatchObject({ level: "ok", daysLeft: 1 });
    expect(taskStatus({}, 1, "2026-06-14", "2026-06-15")).toMatchObject({ level: "soon", daysLeft: 0 });
    // Weekly tasks get a 2 day window
    expect(taskStatus({}, 7, "2026-06-10", "2026-06-15")).toMatchObject({ level: "soon", daysLeft: 2 });
  });

  it("never marks out-of-season tasks due", () => {
    const snow = { months: [11, 12, 1, 2, 3] };
    expect(taskStatus(snow, 1, null, "2026-07-04").level).toBe("seasonal");
    expect(taskStatus(snow, 1, null, "2026-12-04").level).toBe("never");
  });

  it("validates custom tasks", () => {
    expect(validateCustomTask("Fountain pump", "cus", 30)).toBeNull();
    expect(validateCustomTask(" ", "cus", 30)).not.toBeNull();
    expect(validateCustomTask("Pump", "nope", 30)).not.toBeNull();
    expect(validateCustomTask("Pump", "cus", 0)).not.toBeNull();
    expect(validateCustomTask("Pump", "cus", 1.5)).not.toBeNull();
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const otherLocation = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, role: "maintenance" | "cna", loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return { identity, userId: me!._id };
  };
  return {
    locationId,
    otherLocation,
    tech: await make("tech", "maintenance", locationId),
    aide: await make("aide", "cna", locationId),
    outsider: await make("out", "maintenance", otherLocation),
  };
}

const today = new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

describe("PM schedule", () => {
  it("logs work, keeps the latest date when back-dating, and recomputes on delete", async () => {
    const t = convexTest(schema, modules);
    const { locationId, aide, tech } = await setup(t);
    await aide.identity.mutation(api.pmSchedule.logTask, { locationId, taskKey: "fext", doneOn: daysAgo(2), note: "All tagged" });
    // A late entry for an earlier date doesn't pull the due date back
    const oldId = await aide.identity.mutation(api.pmSchedule.logTask, { locationId, taskKey: "fext", doneOn: daysAgo(20) });
    let data = await tech.identity.query(api.pmSchedule.schedule, { locationId, today });
    expect(data?.tasks.find((t) => t.key === "fext")).toMatchObject({ lastDone: daysAgo(2), lastBy: "aide" });

    const history = await tech.identity.query(api.pmSchedule.history, { locationId, taskKey: "fext" });
    expect(history?.map((h) => h.doneOn)).toEqual([daysAgo(2), daysAgo(20)]);
    const newest = history![0]._id;
    await tech.identity.mutation(api.pmSchedule.deleteLog, { id: newest });
    data = await tech.identity.query(api.pmSchedule.schedule, { locationId, today });
    expect(data?.tasks.find((t) => t.key === "fext")?.lastDone).toBe(daysAgo(20));
    await tech.identity.mutation(api.pmSchedule.deleteLog, { id: oldId });
    data = await tech.identity.query(api.pmSchedule.schedule, { locationId, today });
    expect(data?.tasks.find((t) => t.key === "fext")?.lastDone).toBeNull();
  });

  it("refuses future dates, unknown tasks and linked tasks", async () => {
    const t = convexTest(schema, modules);
    const { locationId, aide } = await setup(t);
    const future = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    await expect(aide.identity.mutation(api.pmSchedule.logTask, { locationId, taskKey: "fext", doneOn: future })).rejects.toThrow(/future/);
    await expect(aide.identity.mutation(api.pmSchedule.logTask, { locationId, taskKey: "nope", doneOn: today })).rejects.toThrow(/schedule/);
    await expect(aide.identity.mutation(api.pmSchedule.logTask, { locationId, taskKey: "fdrill", doneOn: today })).rejects.toThrow(/Building Safety/);
  });

  it("takes linked task dates from the Building Safety logs", async () => {
    const t = convexTest(schema, modules);
    const { locationId, otherLocation, tech } = await setup(t);
    const drillDate = daysAgo(10);
    await t.run(async (ctx) => {
      await ctx.db.insert("fire_drills", {
        drillType: "fire", drillDate, shift: "day", year: Number(drillDate.slice(0, 4)), conductedBy: "X", createdBy: tech.userId, locationId,
      });
      // Another community's drill must not count
      await ctx.db.insert("fire_drills", {
        drillType: "disaster", drillDate, shift: "all", year: Number(drillDate.slice(0, 4)), conductedBy: "X", createdBy: tech.userId, locationId: otherLocation,
      });
      await ctx.db.insert("water_temps", {
        locationId, readingAt: new Date().toISOString(), area: "Room 1", tempF: 110, inRange: true, recordedBy: tech.userId, recordedByName: "tech",
      });
    });
    const data = await tech.identity.query(api.pmSchedule.schedule, { locationId, today });
    expect(data?.tasks.find((t) => t.key === "fdrill")?.lastDone).toBe(drillDate);
    expect(data?.tasks.find((t) => t.key === "ddrill")?.lastDone).toBeNull();
    expect(data?.tasks.find((t) => t.key === "wtemp")?.lastDone).toBeTruthy();
  });

  it("lets maintenance change intervals and add tasks, but not other staff or communities", async () => {
    const t = convexTest(schema, modules);
    const { locationId, aide, tech, outsider } = await setup(t);
    await expect(aide.identity.mutation(api.pmSchedule.setInterval, { locationId, taskKey: "filt", days: 30 })).rejects.toThrow(/maintenance staff/);
    await expect(outsider.identity.mutation(api.pmSchedule.setInterval, { locationId, taskKey: "filt", days: 30 })).rejects.toThrow(/access/);
    await expect(outsider.identity.mutation(api.pmSchedule.logTask, { locationId, taskKey: "filt", doneOn: today })).rejects.toThrow(/access/);

    await tech.identity.mutation(api.pmSchedule.setInterval, { locationId, taskKey: "filt", days: 30 });
    const key = await tech.identity.mutation(api.pmSchedule.addCustomTask, { locationId, name: "Fountain pump", group: "bext", days: 14 });
    await expect(tech.identity.mutation(api.pmSchedule.addCustomTask, { locationId, name: "fountain pump", group: "bext", days: 14 })).rejects.toThrow(/already/);
    await aide.identity.mutation(api.pmSchedule.logTask, { locationId, taskKey: key, doneOn: today });

    let data = await aide.identity.query(api.pmSchedule.schedule, { locationId, today });
    expect(data?.canEdit).toBe(false);
    expect(data?.tasks.find((t) => t.key === "filt")).toMatchObject({ days: 30, defaultDays: 90 });
    expect(data?.tasks.find((t) => t.key === key)).toMatchObject({ name: "Fountain pump", custom: true, lastDone: today });
    // The other community's schedule is untouched
    const other = await outsider.identity.query(api.pmSchedule.schedule, { today });
    expect(other?.tasks.find((t) => t.key === "filt")?.days).toBe(90);

    await tech.identity.mutation(api.pmSchedule.setInterval, { locationId, taskKey: "filt", days: null });
    await tech.identity.mutation(api.pmSchedule.removeCustomTask, { locationId, taskKey: key });
    await expect(tech.identity.mutation(api.pmSchedule.removeCustomTask, { locationId, taskKey: "filt" })).rejects.toThrow(/your own/);
    data = await tech.identity.query(api.pmSchedule.schedule, { locationId, today });
    expect(data?.tasks.find((t) => t.key === "filt")?.days).toBe(90);
    expect(data?.tasks.some((t) => t.key === key)).toBe(false);
  });
});
