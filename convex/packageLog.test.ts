import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { daysWaiting, familyNoteText, isOverdue, validateHandoff, validateReceive } from "./packageLogLogic";

describe("package log rules", () => {
  it("validates received items and hand-offs", () => {
    const ok = { kind: "package", carrier: "ups", pieces: 1 };
    expect(validateReceive(ok)).toBeNull();
    expect(validateReceive({ ...ok, kind: "box" })).toMatch(/kind/);
    expect(validateReceive({ ...ok, carrier: "pigeon" })).toMatch(/carrier/);
    expect(validateReceive({ ...ok, pieces: 0 })).toMatch(/Pieces/);
    expect(validateReceive({ ...ok, pieces: 1.5 })).toMatch(/Pieces/);
    expect(validateReceive({ ...ok, description: "x".repeat(201) })).toMatch(/description/);
    expect(validateHandoff({ handedTo: " " })).toMatch(/picked/);
    expect(validateHandoff({ handedTo: "Jane Doe" })).toBeNull();
  });

  it("counts days waiting and writes the family note", () => {
    const now = Date.parse("2026-11-11T12:00:00.000Z");
    expect(daysWaiting("2026-11-11T08:00:00.000Z", now)).toBe(0);
    expect(daysWaiting("2026-11-08T11:00:00.000Z", now)).toBe(3);
    expect(isOverdue("2026-11-08T11:00:00.000Z", now)).toBe(true);
    expect(isOverdue("2026-11-10T11:00:00.000Z", now)).toBe(false);
    expect(familyNoteText({ kind: "package", carrier: "amazon", pieces: 1, firstName: "Jane" }))
      .toBe("A package from Amazon arrived for Jane at the front desk. We'll make sure it gets to them.");
    expect(familyNoteText({ kind: "mail", carrier: "courier", pieces: 3, firstName: "Jane", description: "Cards" }))
      .toMatch(/^3 pieces of mail \(Cards\) arrived for Jane/);
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const otherLocation = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, role: "front_desk" | "cna", loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return identity;
  };
  const desk = await make("desk", "front_desk", locationId);
  const aide = await make("aide", "cna", locationId);
  const outsider = await make("out", "front_desk", otherLocation);
  const leadId = await t.run(async (ctx) => {
    const creator = (await ctx.db.query("users").first())!._id;
    return ctx.db.insert("leads", { firstName: "Jane", lastName: "Doe", stage: "moved_in", locationId, createdBy: creator });
  });
  return { locationId, desk, aide, outsider, leadId };
}

const base = { kind: "package" as const, carrier: "ups" as const, pieces: 1 };

describe("package log", () => {
  it("receives, notifies family, and hands off items per community", async () => {
    const t = convexTest(schema, modules);
    const { locationId, desk, aide, outsider, leadId } = await setup(t);
    const a = await aide.mutation(api.packageLog.receive, { ...base, locationId, leadId, notifyFamily: true, storedAt: " Shelf B " });
    const b = await desk.mutation(api.packageLog.receive, { ...base, locationId, leadId, kind: "mail", carrier: "usps", notifyFamily: false });
    await expect(outsider.mutation(api.packageLog.receive, { ...base, locationId, leadId, notifyFamily: false })).rejects.toThrow(/access/);
    expect(await outsider.query(api.packageLog.waiting, { locationId })).toBeNull();

    const waiting = await desk.query(api.packageLog.waiting, { locationId });
    expect(waiting?.items).toHaveLength(2);
    const first = waiting!.items.find((i) => i._id === a)!;
    expect(first).toMatchObject({ residentName: "Jane Doe", receivedByName: "aide", storedAt: "Shelf B", status: "waiting" });
    expect(first.familyUpdateId).toBeDefined();
    const note = await t.run((ctx) => ctx.db.get(first.familyUpdateId!));
    expect(note).toMatchObject({ leadId, visibleToFamily: true });
    expect(note?.content).toMatch(/package from UPS arrived for Jane/);

    await expect(outsider.mutation(api.packageLog.deliver, { ids: [a], handedTo: "Jane" })).rejects.toThrow(/access|isn't in your community/);
    expect(await desk.mutation(api.packageLog.deliver, { ids: [a, b], handedTo: " Jane Doe " })).toBe(2);
    // A second device handing off the same items does nothing.
    expect(await aide.mutation(api.packageLog.deliver, { ids: [a], handedTo: "Jane" })).toBe(0);
    expect((await desk.query(api.packageLog.waiting, { locationId }))?.items).toHaveLength(0);

    const history = await desk.query(api.packageLog.history, { locationId, filter: { kind: "resident", leadId }, paginationOpts: { numItems: 10, cursor: null } });
    expect(history.page).toHaveLength(2);
    expect(history.page.every((r) => r.status === "delivered" && r.handedTo === "Jane Doe" && r.closedByName === "desk")).toBe(true);
  });

  it("only accepts current residents, returns to sender, reopens, and limits deleting", async () => {
    const t = convexTest(schema, modules);
    const { locationId, desk, aide, leadId } = await setup(t);
    const movedOut = await t.run(async (ctx) => {
      const creator = (await ctx.db.query("users").first())!._id;
      return ctx.db.insert("leads", { firstName: "Old", lastName: "Resident", stage: "moved_out", locationId, createdBy: creator });
    });
    await expect(desk.mutation(api.packageLog.receive, { ...base, locationId, leadId: movedOut, notifyFamily: false })).rejects.toThrow(/isn't living/);

    const id = await aide.mutation(api.packageLog.receive, { ...base, locationId, leadId, notifyFamily: false });
    await expect(aide.mutation(api.packageLog.markReturned, { id, note: " " })).rejects.toThrow(/why/);
    await aide.mutation(api.packageLog.markReturned, { id, note: "Refused" });
    let row = await t.run((ctx) => ctx.db.get(id));
    expect(row).toMatchObject({ status: "returned", closeNote: "Refused", closedByName: "aide" });

    await aide.mutation(api.packageLog.reopen, { id });
    row = await t.run((ctx) => ctx.db.get(id));
    expect(row?.status).toBe("waiting");
    expect(row?.closedAt).toBeUndefined();

    await expect(aide.mutation(api.packageLog.remove, { id })).rejects.toThrow(/front desk/);
    await desk.mutation(api.packageLog.remove, { id });
    expect(await t.run((ctx) => ctx.db.get(id))).toBeNull();
  });
});
