import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { isStale, nameKey, publicName, validateSignIn } from "./visitorLogLogic";

describe("visitor log rules", () => {
  it("validates sign-ins", () => {
    const ok = { visitorName: "Susan Miller", reason: "family", visitingName: "Jane Doe" };
    expect(validateSignIn(ok)).toBeNull();
    expect(validateSignIn({ ...ok, visitorName: "  " })).toMatch(/name/);
    expect(validateSignIn({ ...ok, reason: "party" })).toMatch(/reason/);
    expect(validateSignIn({ ...ok, visitingName: "" })).toMatch(/see/);
    expect(validateSignIn({ ...ok, visitingName: "", leadId: "abc" })).toBeNull();
    expect(validateSignIn({ ...ok, notes: "x".repeat(301) })).toMatch(/notes/);
  });

  it("shortens names for the lobby screen and matches names loosely", () => {
    expect(publicName("Susan  Miller")).toBe("Susan M.");
    expect(publicName("Mary Ann van der berg")).toBe("Mary B.");
    expect(publicName("Cher")).toBe("Cher");
    expect(nameKey("  jane   DOE ")).toBe("jane doe");
    expect(isStale("2026-11-10T23:00:00.000Z", "2026-11-11T07:00:00.000Z")).toBe(true);
    expect(isStale("2026-11-11T08:00:00.000Z", "2026-11-11T07:00:00.000Z")).toBe(false);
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

describe("visitor log", () => {
  it("signs visitors in and out and keeps them per community", async () => {
    const t = convexTest(schema, modules);
    const { locationId, desk, outsider, leadId } = await setup(t);
    const id = await desk.mutation(api.visitorLog.signIn, { locationId, visitorName: "Susan Miller", reason: "family", leadId });
    await expect(desk.mutation(api.visitorLog.signIn, { locationId, visitorName: "susan  miller", reason: "family", leadId })).rejects.toThrow(/already signed in/);
    await expect(outsider.mutation(api.visitorLog.signIn, { locationId, visitorName: "Bob", reason: "friend", leadId })).rejects.toThrow(/access/);
    await expect(outsider.mutation(api.visitorLog.signOut, { id })).rejects.toThrow(/access/);

    const now = await desk.query(api.visitorLog.current, { locationId });
    expect(now?.visitors).toHaveLength(1);
    expect(now?.visitors[0]).toMatchObject({ visitingName: "Jane Doe", status: "in", signedInByName: "desk" });
    expect((await outsider.query(api.visitorLog.current, { locationId }))).toBeNull();

    await desk.mutation(api.visitorLog.signOut, { id });
    expect((await desk.query(api.visitorLog.current, { locationId }))?.visitors).toHaveLength(0);
    const history = await desk.query(api.visitorLog.history, { locationId, filter: { kind: "resident", leadId }, paginationOpts: { numItems: 10, cursor: null } });
    expect(history.page[0]).toMatchObject({ status: "out", signedOutByName: "desk" });
  });

  it("links tablet sign-ins to the resident by name and hides last names on the tablet", async () => {
    const t = convexTest(schema, modules);
    const { locationId, desk, leadId } = await setup(t);
    await desk.mutation(api.visitorLog.signIn, { locationId, selfService: true, visitorName: "Tom Jones", reason: "friend", visitingName: " jane doe " });
    await desk.mutation(api.visitorLog.signIn, { locationId, selfService: true, visitorName: "Ann Lee", reason: "vendor", visitingName: "Maintenance" });
    const board = await desk.query(api.visitorLog.kioskBoard, { locationId });
    expect(board?.visitors.map((v) => v.name)).toEqual(["Ann L.", "Tom J."]);
    const now = await desk.query(api.visitorLog.current, { locationId });
    const tom = now?.visitors.find((v) => v.visitorName === "Tom Jones");
    expect(tom).toMatchObject({ leadId, visitingName: "Jane Doe", selfService: true, signedInByName: "Lobby tablet" });
    expect(now?.visitors.find((v) => v.visitorName === "Ann Lee")?.leadId).toBeUndefined();
  });

  it("clears visitors left signed in from earlier days and limits deleting", async () => {
    const t = convexTest(schema, modules);
    const { locationId, desk, aide, leadId } = await setup(t);
    const id = await aide.mutation(api.visitorLog.signIn, { locationId, visitorName: "Old Visitor", reason: "family", leadId });
    await t.run((ctx) => ctx.db.patch(id, { signedInAt: "2020-01-01T15:00:00.000Z" }));
    await aide.mutation(api.visitorLog.signIn, { locationId, visitorName: "New Visitor", reason: "family", leadId });
    expect(await aide.mutation(api.visitorLog.signOutBefore, { locationId, beforeIso: "2021-01-01T00:00:00.000Z" })).toBe(1);
    expect((await aide.query(api.visitorLog.current, { locationId }))?.visitors.map((v) => v.visitorName)).toEqual(["New Visitor"]);
    await expect(aide.mutation(api.visitorLog.remove, { id })).rejects.toThrow(/front desk/);
    await desk.mutation(api.visitorLog.remove, { id });
  });
});
