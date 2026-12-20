import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { checkEntry, dialable } from "./callListLogic";

describe("call list rules", () => {
  it("only accepts dialable numbers", () => {
    expect(dialable("(435) 555-0123")).toBe("4355550123");
    expect(dialable("+1 435 555 0123")).toBe("+14355550123");
    expect(dialable("911")).toBe("911");
    expect(dialable("ext")).toBeNull();
    expect(checkEntry({ name: " ", phone: "911" })).toMatch(/name/);
    expect(checkEntry({ name: "DON", phone: "n/a" })).toMatch(/phone/);
  });
});

async function setup() {
  const t = convexTest(schema, modules);
  const [home, other] = await t.run(async (ctx) => [
    await ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }),
    await ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }),
  ]);
  const make = async (subject: string, role: "admin" | "cna", loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return { identity, id: me!._id };
  };
  return { admin: await make("admin", "admin", home), cna: await make("cna", "cna", home), far: await make("far", "admin", other) };
}

describe("emergency call list", () => {
  it("is managed by admins, visible to staff, ordered and community-scoped", async () => {
    const s = await setup();
    await expect(s.cna.identity.mutation(api.callList.add, { section: "staff", name: "X", phone: "555-1234" })).rejects.toThrow(/Only administrators/);
    await expect(s.admin.identity.mutation(api.callList.add, { section: "staff", name: "Far", phone: "555", userId: s.far.id })).rejects.toThrow(/isn't at this community/);
    const a = await s.admin.identity.mutation(api.callList.add, { section: "staff", name: "Ann", role: "Administrator", phone: "555-0001" });
    const b = await s.admin.identity.mutation(api.callList.add, { section: "staff", name: "Dana", role: "DON", phone: "555-0002" });
    await s.admin.identity.mutation(api.callList.add, { section: "agency", name: "Dixie Regional", phone: "435-251-1000" });

    await s.admin.identity.mutation(api.callList.move, { id: b, direction: "up" });
    let view = await s.cna.identity.query(api.callList.list, {});
    expect(view?.canManage).toBe(false);
    expect(view?.entries.filter((e) => e.section === "staff").map((e) => e.name)).toEqual(["Dana", "Ann"]);
    expect(view?.entries).toHaveLength(3);

    await expect(s.far.identity.mutation(api.callList.remove, { id: a })).rejects.toThrow(/not found/);
    await s.admin.identity.mutation(api.callList.update, { id: a, section: "staff", name: "Ann A.", phone: "555-0009" });
    await s.admin.identity.mutation(api.callList.remove, { id: b });
    view = await s.cna.identity.query(api.callList.list, {});
    expect(view?.entries.filter((e) => e.section === "staff").map((e) => [e.name, e.phone])).toEqual([["Ann A.", "555-0009"]]);
    expect((await s.far.identity.query(api.callList.list, {}))?.entries).toHaveLength(0);
  });
});
