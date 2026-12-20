import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { fingerprint, suggestedAckKind, summarize, validateAck, validateItem } from "./belongingsLogic";

describe("belongings rules", () => {
  it("validates items and sign-offs", () => {
    const ok = { item: "Recliner", quantity: 1, category: "furniture", valueCents: 45000 };
    expect(validateItem(ok)).toBeNull();
    expect(validateItem({ ...ok, item: " " })).toMatch(/Name/);
    expect(validateItem({ ...ok, category: "cars" })).toMatch(/category/);
    expect(validateItem({ ...ok, quantity: 0 })).toMatch(/Quantity/);
    expect(validateItem({ ...ok, quantity: 1.5 })).toMatch(/Quantity/);
    expect(validateItem({ ...ok, valueCents: -1 })).toMatch(/value/);
    expect(validateItem({ ...ok, valueCents: 10.5 })).toMatch(/value/);
    expect(validateAck({ signerName: "Mary", relationship: "" })).toMatch(/related/);
    expect(validateAck({ signerName: "Mary", relationship: "Daughter" })).toBeNull();
  });

  it("totals the list and notices changes", () => {
    const items = [
      { _id: "a", item: "Ring", quantity: 1, valueCents: 20000, status: "in_room" as const },
      { _id: "b", item: "Shirts", quantity: 6, status: "returned" as const },
    ];
    expect(summarize(items)).toEqual({ entries: 2, pieces: 7, valueCents: 20000, inRoom: 1, reviewed: 1, missing: 0 });
    const before = fingerprint(items);
    expect(fingerprint([...items].reverse())).toBe(before);
    expect(fingerprint([{ ...items[0], status: "missing" }, items[1]])).not.toBe(before);
    expect(suggestedAckKind("moved_in", false)).toBe("move_in");
    expect(suggestedAckKind("moved_in", true)).toBe("update");
    expect(suggestedAckKind("moved_out", true)).toBe("move_out");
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
  return { desk, aide, outsider, leadId };
}

const ring = { item: "Wedding ring", category: "jewelry" as const, quantity: 1, valueCents: 120000, addedOn: "2026-11-11" };

describe("belongings inventory", () => {
  it("keeps items per community and tracks sign-offs", async () => {
    const t = convexTest(schema, modules);
    const { desk, outsider, leadId } = await setup(t);
    await expect(outsider.mutation(api.belongings.add, { leadId, ...ring })).rejects.toThrow(/access|isn't in your community/);
    await expect(desk.mutation(api.belongings.acknowledge, { leadId, kind: "move_in", signerName: "Mary", relationship: "Daughter" })).rejects.toThrow(/before/);

    const id = await desk.mutation(api.belongings.add, { leadId, ...ring });
    expect(await outsider.query(api.belongings.forResident, { leadId })).toBeNull();
    let view = await desk.query(api.belongings.forResident, { leadId });
    expect(view?.summary.valueCents).toBe(120000);
    expect(view?.changedSinceAck).toBe(true);

    await desk.mutation(api.belongings.acknowledge, { leadId, kind: "move_in", signerName: "Mary", relationship: "Daughter" });
    view = await desk.query(api.belongings.forResident, { leadId });
    expect(view?.changedSinceAck).toBe(false);
    expect(view?.suggestedKind).toBe("update");

    await desk.mutation(api.belongings.update, { id, item: "Wedding ring", category: "jewelry", quantity: 1, valueCents: 150000 });
    view = await desk.query(api.belongings.forResident, { leadId });
    expect(view?.changedSinceAck).toBe(true);
  });

  it("protects signed items and requires a full review before the move-out sign-off", async () => {
    const t = convexTest(schema, modules);
    const { desk, aide, leadId } = await setup(t);
    const id = await aide.mutation(api.belongings.add, { leadId, ...ring });
    await desk.mutation(api.belongings.acknowledge, { leadId, kind: "move_in", signerName: "Jane Doe", relationship: "Self" });

    await expect(aide.mutation(api.belongings.remove, { id })).rejects.toThrow(/signed list/);
    const fresh = await aide.mutation(api.belongings.add, { leadId, ...ring, item: "Walker", category: "mobility", valueCents: undefined });
    await aide.mutation(api.belongings.remove, { id: fresh }); // not signed yet, so anyone can fix it

    await expect(desk.mutation(api.belongings.acknowledge, { leadId, kind: "move_out", signerName: "Mary", relationship: "Daughter" })).rejects.toThrow(/still in the room/);
    await aide.mutation(api.belongings.setStatus, { id, status: "returned", note: "Given to Mary" });
    await desk.mutation(api.belongings.acknowledge, { leadId, kind: "move_out", signerName: "Mary", relationship: "Daughter" });
    const status = await desk.query(api.belongings.moveOutStatus, { leadId });
    expect(status?.moveOutAck?.signerName).toBe("Mary");
    expect(status?.summary.reviewed).toBe(1);

    await desk.mutation(api.belongings.remove, { id });
    expect((await desk.query(api.belongings.forResident, { leadId }))?.items).toHaveLength(0);
  });
});
