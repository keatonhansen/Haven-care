import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { licenseStatus, validateVisit } from "./pestControlLogic";

describe("pest control rules", () => {
  it("warns 60 days before a license expires", () => {
    expect(licenseStatus("2026-08-14", "2026-06-15")).toMatchObject({ level: "expiring", daysLeft: 60 });
    expect(licenseStatus("2026-08-15", "2026-06-15").level).toBe("ok");
    expect(licenseStatus("2026-06-15", "2026-06-15")).toMatchObject({ level: "expiring", daysLeft: 0 });
    expect(licenseStatus("2026-06-14", "2026-06-15")).toMatchObject({ level: "expired", daysLeft: -1 });
  });

  it("validates visits", () => {
    const ok = { serviceDate: "2026-06-01", areas: ["Kitchen"], pests: ["Ants"], activity: "low" };
    expect(validateVisit(ok, "2026-06-15")).toBeNull();
    expect(validateVisit({ ...ok, serviceDate: "2026-06-20" }, "2026-06-15")).toMatch(/future/);
    expect(validateVisit({ ...ok, areas: [] }, "2026-06-15")).toMatch(/area/);
    expect(validateVisit({ ...ok, areas: ["Moon"] }, "2026-06-15")).toMatch(/area/);
    expect(validateVisit({ ...ok, activity: "none" }, "2026-06-15")).toMatch(/activity/);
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
  return {
    locationId, otherLocation,
    tech: await make("tech", "maintenance", locationId),
    aide: await make("aide", "cna", locationId),
    outsider: await make("out", "maintenance", otherLocation),
  };
}

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const today = daysAgo(0);
const provider = { kind: "contractor" as const, name: "Sam Ortiz", company: "Wasatch Pest", licenseNumber: "UT-1234", licenseExpires: "2030-01-01" };

describe("pest control", () => {
  it("only lets maintenance manage providers at their own community", async () => {
    const t = convexTest(schema, modules);
    const { locationId, tech, aide, outsider } = await setup(t);
    await expect(aide.mutation(api.pestControl.saveProvider, { locationId, ...provider })).rejects.toThrow(/maintenance staff/);
    await expect(outsider.mutation(api.pestControl.saveProvider, { locationId, ...provider })).rejects.toThrow(/access/);
    const id = await tech.mutation(api.pestControl.saveProvider, { locationId, ...provider });
    await expect(outsider.mutation(api.pestControl.removeProvider, { id })).rejects.toThrow(/access/);
    expect((await aide.query(api.pestControl.overview, { locationId }))?.providers).toHaveLength(1);
    expect((await outsider.query(api.pestControl.overview, {}))?.providers).toHaveLength(0);
  });

  it("logs visits, feeds the PM schedule, and keeps the record after a provider is removed", async () => {
    const t = convexTest(schema, modules);
    const { locationId, tech, aide, otherLocation } = await setup(t);
    const providerId = await tech.mutation(api.pestControl.saveProvider, { locationId, ...provider });
    await aide.mutation(api.pestControl.logVisit, { locationId, serviceDate: daysAgo(3), providerId, areas: ["Kitchen"], pests: ["Ants"], activity: "low" });
    await aide.mutation(api.pestControl.logVisit, { locationId, serviceDate: daysAgo(40), areas: ["Storage"], pests: [], activity: "none" });

    const schedule = await tech.query(api.pmSchedule.schedule, { locationId, today });
    expect(schedule?.tasks.find((x) => x.key === "pest")?.lastDone).toBe(daysAgo(3));
    await expect(aide.mutation(api.pmSchedule.logTask, { locationId, taskKey: "pest", doneOn: today })).rejects.toThrow(/Pest Control/);

    await tech.mutation(api.pestControl.removeProvider, { id: providerId });
    const visits = await aide.query(api.pestControl.listVisits, { locationId });
    expect(visits?.map((x) => x.providerName)).toEqual(["Wasatch Pest (Sam Ortiz)", "Staff inspection"]);
    // A removed provider can't be picked for new visits
    await expect(aide.mutation(api.pestControl.logVisit, { locationId, serviceDate: today, providerId, areas: ["Kitchen"], pests: [], activity: "none" })).rejects.toThrow(/provider/);

    // Another community's provider can't be used here either
    const otherProvider = await t.run((ctx) => ctx.db.insert("pest_providers", { locationId: otherLocation, ...provider, active: true }));
    await expect(aide.mutation(api.pestControl.logVisit, { locationId, serviceDate: today, providerId: otherProvider, areas: ["Kitchen"], pests: [], activity: "none" })).rejects.toThrow(/provider/);
  });

  it("lets only the logger or maintenance delete a visit", async () => {
    const t = convexTest(schema, modules);
    const { locationId, tech, aide } = await setup(t);
    const mine = await tech.mutation(api.pestControl.logVisit, { locationId, serviceDate: today, areas: ["Kitchen"], pests: [], activity: "none" });
    await expect(aide.mutation(api.pestControl.deleteVisit, { id: mine })).rejects.toThrow(/logged it/);
    const theirs = await aide.mutation(api.pestControl.logVisit, { locationId, serviceDate: today, areas: ["Laundry"], pests: [], activity: "none" });
    await tech.mutation(api.pestControl.deleteVisit, { id: theirs });
    await aide.query(api.pestControl.listVisits, { locationId }).then((list) => expect(list).toHaveLength(1));
  });
});
