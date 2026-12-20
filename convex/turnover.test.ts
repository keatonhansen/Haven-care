import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { TURNOVER_STEPS, checklistProgress, validateStep } from "./turnoverLogic";

describe("turnover checklist rules", () => {
  it("is ready only when all 11 steps are done", () => {
    expect(TURNOVER_STEPS).toHaveLength(11);
    const stamp = { on: "2026-01-01T00:00:00Z", by: "Sam" };
    const all = Object.fromEntries(TURNOVER_STEPS.map((s) => [s.key, stamp]));
    expect(checklistProgress(all)).toEqual({ done: 11, total: 11, ready: true });
    const { final_clean: _skip, ...most } = all;
    expect(checklistProgress(most)).toMatchObject({ done: 10, ready: false });
    expect(checklistProgress(undefined)).toMatchObject({ done: 0, ready: false });
  });

  it("requires an in-range hot water temperature on the plumbing step", () => {
    expect(validateStep("walls", undefined, undefined)).toBeNull();
    expect(validateStep("plumbing", undefined, undefined)).toMatch(/temperature/);
    expect(validateStep("plumbing", 125, undefined)).toMatch(/105-120/);
    expect(validateStep("plumbing", 110, undefined)).toBeNull();
    expect(validateStep("walls", 110, undefined)).toMatch(/plumbing/);
    expect(validateStep("moon", undefined, undefined)).toMatch(/Unknown/);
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
    return identity;
  };
  const roomId = await t.run((ctx) => ctx.db.insert("rooms", { roomNumber: "12", roomType: "studio", status: "maintenance", turnoverSince: "2026-01-05", locationId }));
  return {
    locationId, roomId,
    tech: await make("tech", "maintenance", locationId),
    aide: await make("aide", "cna", locationId),
    outsider: await make("out", "maintenance", otherLocation),
  };
}

describe("turnover checklist", () => {
  it("tracks steps per turnover and shows ready on the census board", async () => {
    const t = convexTest(schema, modules);
    const { locationId, roomId, tech, outsider } = await setup(t);
    await expect(outsider.mutation(api.turnover.completeStep, { roomId, step: "walls" })).rejects.toThrow(/access/);
    let last = { ready: false };
    for (const s of TURNOVER_STEPS) {
      last = await tech.mutation(api.turnover.completeStep, { roomId, step: s.key, tempF: s.key === "plumbing" ? 112 : undefined });
    }
    expect(last.ready).toBe(true);
    const board = await tech.query(api.rooms.board, { locationId, today: "2026-01-10" });
    expect(board?.rooms[0].makeReady).toMatchObject({ ready: true, done: 11 });

    // A new turnover of the same apartment starts a fresh checklist
    await t.run((ctx) => ctx.db.patch(roomId, { turnoverSince: "2026-06-01" }));
    const list = await tech.query(api.turnover.list, { locationId });
    expect(list?.units[0]).toMatchObject({ done: 0, ready: false });
  });

  it("only lets the checker or maintenance undo a step, and rejects rooms not in turnover", async () => {
    const t = convexTest(schema, modules);
    const { locationId, roomId, tech, aide } = await setup(t);
    await tech.mutation(api.turnover.completeStep, { roomId, step: "walls" });
    await expect(aide.mutation(api.turnover.undoStep, { roomId, step: "walls" })).rejects.toThrow(/maintenance staff/);
    await aide.mutation(api.turnover.completeStep, { roomId, step: "locks" });
    await aide.mutation(api.turnover.undoStep, { roomId, step: "locks" });
    await tech.mutation(api.turnover.undoStep, { roomId, step: "walls" });
    expect((await tech.query(api.turnover.list, { locationId }))?.units[0].done).toBe(0);
    await t.run((ctx) => ctx.db.patch(roomId, { status: "available" }));
    await expect(tech.mutation(api.turnover.completeStep, { roomId, step: "walls" })).rejects.toThrow(/isn't in turnover/);
  });
});
