import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { assignmentProblem, partnerCounts, partnerProblem } from "./carePartnersLogic";

type Role = "corporate" | "admin" | "nursing" | "cna" | "sales";

async function setup(t: ReturnType<typeof convexTest>) {
  const a = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const b = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, role: Role, loc?: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return { identity, id: me!._id };
  };
  const admin = await make("adm", "admin", a);
  const lead = (loc: Id<"locations">, firstName: string) =>
    t.run((ctx) => ctx.db.insert("leads", { firstName, lastName: "Lee", stage: "moved_in", createdBy: admin.id, locationId: loc }));
  return {
    a, b,
    corp: (await make("corp", "corporate")).identity,
    admin: admin.identity,
    nurse: (await make("nurse", "nursing", a)).identity,
    cna: (await make("cna", "cna", a)).identity,
    sales: (await make("sales", "sales", a)).identity,
    adminB: (await make("admB", "admin", b)).identity,
    ann: await lead(a, "Ann"),
    bob: await lead(a, "Bob"),
    otherResident: await lead(b, "Cy"),
  };
}

const hospice = { name: "Sunrise Hospice", type: "hospice" as const, phone: "435-555-0100" };

describe("care partner rules", () => {
  it("validates partner details", () => {
    expect(partnerProblem({ name: " " })).toMatch(/name/);
    expect(partnerProblem({ name: "X", email: "nope" })).toMatch(/email/);
    expect(partnerProblem({ name: "X", website: "example.com" })).toMatch(/http/);
    expect(partnerProblem({ name: "X", email: "a@b.co", website: "https://x.org" })).toBeNull();
  });

  it("validates links and counts current and past residents", () => {
    expect(assignmentProblem({ startedOn: "2026-13-40x" }, "2026-12-17")).toMatch(/valid/);
    expect(assignmentProblem({ startedOn: "2026-12-18" }, "2026-12-17")).toMatch(/future/);
    expect(assignmentProblem({ startedOn: "2026-12-17", role: "PT" }, "2026-12-17")).toBeNull();
    expect(assignmentProblem({ role: "x".repeat(121) }, "2026-12-17")).toMatch(/120/);
    expect(partnerCounts([{}, {}, { endedOn: "2026-01-01" }])).toEqual({ current: 2, past: 1 });
  });
});

describe("care partners", () => {
  it("managers add partners, nurses link them, and each partner lists its residents", async () => {
    const t = convexTest(schema, modules);
    const { admin, nurse, ann, bob } = await setup(t);
    const partnerId = await admin.mutation(api.carePartners.create, hospice);

    const annLink = await nurse.mutation(api.carePartners.assign, { leadId: ann, partnerId, role: "Comfort care", startedOn: "2026-11-01" });
    await nurse.mutation(api.carePartners.assign, { leadId: bob, partnerId });
    // The same partner can't be linked twice while it still serves them
    await expect(nurse.mutation(api.carePartners.assign, { leadId: ann, partnerId })).rejects.toThrow(/already linked/);

    let list = await nurse.query(api.carePartners.list, {});
    expect(list?.canManage).toBe(true);
    expect(list?.partners[0]).toMatchObject({ typeLabel: "Hospice", counts: { current: 2, past: 0 } });

    // Ending keeps the link as history; it can't be ended before it started
    await expect(nurse.mutation(api.carePartners.endAssignment, { id: annLink, endedOn: "2026-10-01" })).rejects.toThrow(/before the start/);
    await nurse.mutation(api.carePartners.endAssignment, { id: annLink, endedOn: "2026-12-01" });
    await expect(nurse.mutation(api.carePartners.endAssignment, { id: annLink, endedOn: "2026-12-02" })).rejects.toThrow(/already stopped/);
    list = await nurse.query(api.carePartners.list, {});
    expect(list?.partners[0].counts).toEqual({ current: 1, past: 1 });

    const served = await nurse.query(api.carePartners.residents, { partnerId });
    expect(served?.map((r) => [r.name, r.endedOn])).toEqual([["Bob Lee", null], ["Ann Lee", "2026-12-01"]]);

    const profile = await nurse.query(api.carePartners.forLead, { leadId: ann });
    expect(profile?.current).toHaveLength(0);
    expect(profile?.past[0]).toMatchObject({ name: "Sunrise Hospice", role: "Comfort care" });

    // After ending, the partner can be linked again
    await nurse.mutation(api.carePartners.assign, { leadId: ann, partnerId });

    // Partners that served residents are archived, not deleted; archived ones can't be linked
    await expect(admin.mutation(api.carePartners.remove, { id: partnerId })).rejects.toThrow(/Archive/);
    await admin.mutation(api.carePartners.setActive, { id: partnerId, isActive: false });
    await nurse.mutation(api.carePartners.removeAssignment, { id: annLink });
    await expect(nurse.mutation(api.carePartners.assign, { leadId: bob, partnerId })).rejects.toThrow(/archived/);

    const logs = await t.run((ctx) => ctx.db.query("audit_logs").collect());
    const actions = logs.map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining([
      "care_partner.create", "lead.care_partner_add", "lead.care_partner_end", "lead.care_partner_remove", "care_partner.archive",
    ]));
    expect(logs.find((l) => l.action === "lead.care_partner_add")?.leadId).toBe(ann);
  });

  it("lets every staff member look up partners but only some change them", async () => {
    const t = convexTest(schema, modules);
    const { admin, cna, sales, ann } = await setup(t);
    const partnerId = await admin.mutation(api.carePartners.create, hospice);

    expect((await cna.query(api.carePartners.list, {}))?.partners).toHaveLength(1);
    expect((await cna.query(api.carePartners.forLead, { leadId: ann }))?.canEdit).toBe(false);
    expect(await cna.query(api.carePartners.options, {})).toEqual([]);
    await expect(cna.mutation(api.carePartners.assign, { leadId: ann, partnerId })).rejects.toThrow(/permission/);
    await expect(sales.mutation(api.carePartners.create, hospice)).rejects.toThrow(/permission/);
  });

  it("keeps communities apart and shares company-wide partners", async () => {
    const t = convexTest(schema, modules);
    const { a, corp, admin, adminB, otherResident } = await setup(t);
    const partnerId = await admin.mutation(api.carePartners.create, hospice);

    expect((await adminB.query(api.carePartners.list, {}))?.partners).toHaveLength(0);
    expect(await adminB.query(api.carePartners.residents, { partnerId })).toBeNull();
    await expect(adminB.mutation(api.carePartners.update, { id: partnerId, ...hospice, name: "Hijack" })).rejects.toThrow(/another community|isn't in your community/);
    await expect(adminB.mutation(api.carePartners.assign, { leadId: otherResident, partnerId })).rejects.toThrow(/not found|isn't in your community/);
    await expect(admin.mutation(api.carePartners.assign, { leadId: otherResident, partnerId })).rejects.toThrow(/Not authorized|isn't in your community/);

    await expect(admin.mutation(api.carePartners.create, { ...hospice, shared: true })).rejects.toThrow(/corporate/);
    const shared = await corp.mutation(api.carePartners.create, { name: "Valley Pharmacy", type: "pharmacy", shared: true, locationId: a });
    expect((await adminB.query(api.carePartners.list, {}))?.partners.map((p) => p._id)).toEqual([shared]);
    await adminB.mutation(api.carePartners.assign, { leadId: otherResident, partnerId: shared });
    await expect(adminB.mutation(api.carePartners.setActive, { id: shared, isActive: false })).rejects.toThrow(/corporate/);
  });

  it("is hidden and blocked when the section is switched off", async () => {
    const t = convexTest(schema, modules);
    const { a, admin, ann } = await setup(t);
    await t.run((ctx) => ctx.db.insert("feature_settings", { locationId: a, feature: "care_partners", enabled: false, updatedAt: new Date().toISOString(), updatedByName: "Test" }));
    expect(await admin.query(api.carePartners.list, {})).toBeNull();
    expect(await admin.query(api.carePartners.forLead, { leadId: ann })).toBeNull();
    await expect(admin.mutation(api.carePartners.create, hospice)).rejects.toThrow(/turned off/);
  });
});
