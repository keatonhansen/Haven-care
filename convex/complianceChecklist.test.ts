import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

type Role = "admin" | "cna" | "corporate";

async function setup(role: Role = "admin") {
  const t = convexTest(schema, modules);
  const [locationId, otherId] = await t.run(async (ctx) => [
    await ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }),
    await ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }),
  ]);
  const staff = t.withIdentity({ subject: "staff", name: "Dana Kimball" });
  await staff.mutation(api.users.updateCurrentUser, {});
  await t.run(async (ctx) => {
    const user = (await ctx.db.query("users").first())!;
    await ctx.db.patch(user._id, { role, locationId: role === "corporate" ? undefined : locationId });
  });
  return { t, staff, locationId, otherId };
}

const TODAY = "2026-11-09";
const listArgs = { today: TODAY, tzOffsetMinutes: 420 };

async function asRole(t: Awaited<ReturnType<typeof setup>>["t"], role: Role, locationId: string) {
  const other = t.withIdentity({ subject: `u-${role}`, name: `The ${role}` });
  await other.mutation(api.users.updateCurrentUser, {});
  await t.run(async (ctx) => {
    const u = await ctx.db.query("users").withIndex("by_token", (q) => q.eq("tokenIdentifier", `https://convex.test|u-${role}`)).unique();
    await ctx.db.patch(u!._id, { role, locationId: locationId as never });
  });
  return other;
}

describe("compliance checklist", () => {
  it("sets up the 24 Utah checks once and lists them by period", async () => {
    const { staff } = await setup();
    expect(await staff.mutation(api.complianceChecklist.setUpDefaults, {})).toBe(24);
    await expect(staff.mutation(api.complianceChecklist.setUpDefaults, {})).rejects.toThrow(/already has a checklist/);
    const data = await staff.query(api.complianceChecklist.list, listArgs);
    expect(data?.items).toHaveLength(24);
    const weekly = data!.items.find((r) => r.item.cadence === "weekly")!;
    expect(weekly.period.key).toBe("W-2026-46");
    expect(weekly.status).toBe("open");
  });

  it("signs a period off once and records who did it", async () => {
    const { staff } = await setup();
    await staff.mutation(api.complianceChecklist.setUpDefaults, {});
    const [row] = (await staff.query(api.complianceChecklist.list, listArgs))!.items;
    const args = { itemId: row.item._id, today: TODAY, which: "current" as const, status: "complete" as const };
    await staff.mutation(api.complianceChecklist.signOff, args);
    await expect(staff.mutation(api.complianceChecklist.signOff, args)).rejects.toThrow(/Already signed off/);
    const after = (await staff.query(api.complianceChecklist.list, listArgs))!.items[0];
    expect(after.status).toBe("complete");
    expect(after.signoff?.completedByName).toBe("Dana Kimball");
  });

  it("requires a note for an exception", async () => {
    const admin = await setup();
    await admin.staff.mutation(api.complianceChecklist.setUpDefaults, {});
    const [row] = (await admin.staff.query(api.complianceChecklist.list, listArgs))!.items;
    await expect(admin.staff.mutation(api.complianceChecklist.signOff, {
      itemId: row.item._id, today: TODAY, which: "current", status: "exception", notes: " ",
    })).rejects.toThrow(/what went wrong/);
  });

  it("lets caregivers sign off but only administrators change the checklist", async () => {
    const { t, staff, locationId } = await setup();
    await staff.mutation(api.complianceChecklist.setUpDefaults, {});
    const cna = await asRole(t, "cna", locationId);
    const [row] = (await cna.query(api.complianceChecklist.list, listArgs))!.items;
    await cna.mutation(api.complianceChecklist.signOff, { itemId: row.item._id, today: TODAY, which: "current", status: "complete" });
    await expect(cna.mutation(api.complianceChecklist.setActive, { itemId: row.item._id, isActive: false })).rejects.toThrow(/Only administrators/);
    await expect(cna.mutation(api.complianceChecklist.createItem, {
      title: "X", ruleRef: "", category: "Environment", cadence: "daily", ownerRole: "Maintenance",
    })).rejects.toThrow(/Only administrators/);
  });

  it("keeps communities apart", async () => {
    const { t, staff, otherId } = await setup();
    await t.mutation(internal.complianceChecklist.seedAllLocations, {});
    const otherItem = await t.run((ctx) => ctx.db.query("compliance_items").withIndex("by_location", (q) => q.eq("locationId", otherId)).first());
    await expect(staff.mutation(api.complianceChecklist.signOff, {
      itemId: otherItem!._id, today: TODAY, which: "current", status: "complete",
    })).rejects.toThrow(/Choose a community/);
    expect((await staff.query(api.complianceChecklist.list, { ...listArgs, locationId: otherId }))?.locationId).toBeNull();
  });

  it("only lets the signer or an administrator undo", async () => {
    const { t, staff, locationId } = await setup();
    await staff.mutation(api.complianceChecklist.setUpDefaults, {});
    const [row] = (await staff.query(api.complianceChecklist.list, listArgs))!.items;
    const id = await staff.mutation(api.complianceChecklist.signOff, { itemId: row.item._id, today: TODAY, which: "current", status: "complete" });
    const cna = await asRole(t, "cna", locationId);
    await expect(cna.mutation(api.complianceChecklist.undoSignOff, { signoffId: id })).rejects.toThrow(/Only the person/);
    await staff.mutation(api.complianceChecklist.undoSignOff, { signoffId: id });
    expect((await staff.query(api.complianceChecklist.list, listArgs))!.items[0].signoff).toBeNull();
  });

  it("blocks changing how often an item is due once it has sign-offs", async () => {
    const { staff } = await setup();
    await staff.mutation(api.complianceChecklist.setUpDefaults, {});
    const [row] = (await staff.query(api.complianceChecklist.list, listArgs))!.items;
    await staff.mutation(api.complianceChecklist.signOff, { itemId: row.item._id, today: TODAY, which: "current", status: "complete" });
    const { item } = row;
    await expect(staff.mutation(api.complianceChecklist.updateItem, {
      itemId: item._id, title: item.title, ruleRef: item.ruleRef, category: item.category, ownerRole: item.ownerRole, cadence: "weekly",
    })).rejects.toThrow(/already has sign-offs/);
  });

  it("shows fridge log evidence for the linked item", async () => {
    const { t, staff, locationId } = await setup();
    await staff.mutation(api.complianceChecklist.setUpDefaults, {});
    const userId = await t.run(async (ctx) => (await ctx.db.query("users").first())!._id);
    await t.run((ctx) => ctx.db.insert("fridge_temps", {
      locationId, fridgeName: "Med room", readingAt: "2026-11-09T15:00:00.000Z", tempF: 50, inRange: false, recordedBy: userId, recordedByName: "Dana",
    }));
    const fridge = (await staff.query(api.complianceChecklist.list, listArgs))!.items.find((r) => r.item.linkKey === "fridge")!;
    expect(fridge.evidence).toEqual({ ok: false, summary: "1 reading(s) out of range" });
  });
});
