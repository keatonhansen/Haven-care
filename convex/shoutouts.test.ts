import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { countValues, rankRecipients, validateMessage } from "./shoutoutsLogic";

describe("shout-out rules", () => {
  it("ranks recipients by count, then name, with their top value", () => {
    const g = (to: string, value: "teamwork" | "compassion") => ({ toUserId: to, toName: to, fromUserId: "x", value });
    const ranked = rankRecipients([g("Bea", "compassion"), g("Al", "teamwork"), g("Bea", "compassion"), g("Al", "compassion"), g("Cy", "teamwork")]);
    expect(ranked.map((r) => [r.name, r.count])).toEqual([["Al", 2], ["Bea", 2], ["Cy", 1]]);
    expect(ranked[1].topValue).toBe("compassion");
    expect(ranked[0].topValue).toBe("teamwork"); // tie goes to the first value in order
    expect(countValues([{ value: "teamwork" }, { value: "teamwork" }]).teamwork).toBe(2);
  });

  it("validates the message", () => {
    expect(validateMessage("  ")).toMatch(/note/);
    expect(validateMessage("x".repeat(281))).toMatch(/280/);
    expect(validateMessage("Thanks for covering!")).toBeNull();
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const other = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, role: "admin" | "cna", loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return { identity, userId: me!._id };
  };
  return {
    admin: await make("Ada", "admin", locationId),
    ann: await make("Ann", "cna", locationId),
    bob: await make("Bob", "cna", locationId),
    outsider: await make("Out", "cna", other),
  };
}

const MONTH = { from: "2000-01-01T00:00:00.000Z", to: "2100-01-01T00:00:00.000Z" };

describe("shout-outs", () => {
  it("gives a shout-out, notifies them and shows it on the board", async () => {
    const t = convexTest(schema, modules);
    const { ann, bob } = await setup(t);
    await ann.identity.mutation(api.shoutouts.give, { toUserId: bob.userId, value: "teamwork", message: " Covered my hall " });
    const board = await bob.identity.query(api.shoutouts.board, MONTH);
    expect(board!.total).toBe(1);
    expect(board!.receivedByMe).toBe(1);
    expect(board!.feed[0]).toMatchObject({ fromName: "Ann", toName: "Bob", message: "Covered my hall", canDelete: false });
    expect(board!.highlights[0]).toMatchObject({ name: "Bob", count: 1 });
    const notes = await t.run((ctx) => ctx.db.query("notifications").collect());
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ userId: bob.userId, type: "shoutout" });
  });

  it("blocks self, other communities, and lets only the giver or an admin remove", async () => {
    const t = convexTest(schema, modules);
    const { admin, ann, bob, outsider } = await setup(t);
    await expect(ann.identity.mutation(api.shoutouts.give, { toUserId: ann.userId, value: "safety", message: "Me!" })).rejects.toThrow(/yourself/);
    await expect(ann.identity.mutation(api.shoutouts.give, { toUserId: outsider.userId, value: "safety", message: "Hi" })).rejects.toThrow(/team/);
    const id = await ann.identity.mutation(api.shoutouts.give, { toUserId: bob.userId, value: "safety", message: "Thanks" });
    await expect(bob.identity.mutation(api.shoutouts.remove, { id })).rejects.toThrow(/admin/);
    await expect(outsider.identity.mutation(api.shoutouts.remove, { id })).rejects.toThrow(/admin/);
    await admin.identity.mutation(api.shoutouts.remove, { id });
    const board = await ann.identity.query(api.shoutouts.board, MONTH);
    expect(board!.total).toBe(0);
    // Other community sees nothing from this one
    const theirs = await outsider.identity.query(api.shoutouts.board, MONTH);
    expect(theirs!.team.map((p) => p.name)).not.toContain("Ann");
  });
});
