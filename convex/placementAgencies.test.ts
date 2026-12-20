import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { agencyProblem, agencyStats, feeTermsLabel } from "./placementAgenciesLogic";

type Role = "corporate" | "admin" | "sales" | "cna" | "billing";

async function setup(t: ReturnType<typeof convexTest>) {
  const a = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const b = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, role: Role, loc?: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return identity;
  };
  return {
    a, b,
    corp: await make("corp", "corporate"),
    admin: await make("adm", "admin", a),
    sales: await make("sales", "sales", a),
    cna: await make("cna", "cna", a),
    adminB: await make("admB", "admin", b),
  };
}

const flat = { name: "Senior Advisors", feeType: "flat" as const, feeFlatCents: 350_000, contractOnFile: true };

describe("placement agency rules", () => {
  it("validates fee terms and labels them", () => {
    expect(agencyProblem({ name: " ", feeType: "none" })).toMatch(/name/);
    expect(agencyProblem({ name: "X", feeType: "percent_of_rent" })).toMatch(/percent/);
    expect(agencyProblem({ name: "X", feeType: "flat", feeFlatCents: 0 })).toMatch(/flat fee/);
    expect(agencyProblem({ name: "X", feeType: "flat", feeFlatCents: 12.5 })).toMatch(/flat fee/);
    expect(agencyProblem({ name: "X", feeType: "percent_of_rent", feePercent: 100 })).toBeNull();
    expect(feeTermsLabel({ feeType: "percent_of_rent", feePercent: 100 })).toBe("100% of first month's rent");
    expect(feeTermsLabel({ feeType: "flat", feeFlatCents: 350_000 })).toBe("$3,500 per move-in");
  });

  it("counts referrals, move-ins, lost leads and unpaid fees", () => {
    const s = agencyStats(
      [
        { stage: "inquiry" },
        { stage: "tour", lostAt: "2026-01-01T00:00:00Z" },
        { stage: "moved_in" },
        { stage: "moved_out", agencyFeePaidOn: "2026-02-01" },
      ],
      { feeType: "flat", feeFlatCents: 100_00 },
    );
    expect(s).toEqual({ referrals: 4, active: 1, moveIns: 2, lost: 1, conversionRate: 50, feesOwed: 1, feesOwedCents: 100_00 });
    expect(agencyStats([{ stage: "moved_in" }], { feeType: "none" }).feesOwed).toBe(0);
    expect(agencyStats([{ stage: "moved_in" }], { feeType: "percent_of_rent", feePercent: 100 }).feesOwedCents).toBeNull();
  });
});

describe("placement agencies", () => {
  it("admins add agencies; sales links referrals; move-ins and fees roll up", async () => {
    const t = convexTest(schema, modules);
    const { a, admin, sales } = await setup(t);
    const agencyId = await admin.mutation(api.placementAgencies.create, flat);

    const leadId = await sales.mutation(api.leads.create, {
      firstName: "Ann", lastName: "Lee", stage: "inquiry", source: "referral", agencyId, agencyAdvisor: "Sam",
    });
    let list = await sales.query(api.placementAgencies.list, {});
    expect(list?.locationId).toBe(a);
    expect(list?.canManage).toBe(false);
    expect(list?.agencies[0].stats).toMatchObject({ referrals: 1, moveIns: 0, feesOwed: 0 });

    // A fee can't be marked paid before move-in
    await expect(sales.mutation(api.placementAgencies.setFeePaid, { leadId, paidOn: "2026-03-01" })).rejects.toThrow(/after move-in/);
    await t.run((ctx) => ctx.db.patch("leads", leadId, { stage: "moved_in" }));
    list = await sales.query(api.placementAgencies.list, {});
    expect(list?.agencies[0].stats).toMatchObject({ moveIns: 1, feesOwed: 1, feesOwedCents: 350_000 });

    await sales.mutation(api.placementAgencies.setFeePaid, { leadId, paidOn: "2026-03-01" });
    const refs = await sales.query(api.placementAgencies.referrals, { agencyId });
    expect(refs?.[0]).toMatchObject({ advisor: "Sam", feePaidOn: "2026-03-01", feeOwed: false });

    // Agencies with referrals can only be archived, not deleted
    await expect(admin.mutation(api.placementAgencies.remove, { id: agencyId })).rejects.toThrow(/Archive/);
    const logs = await t.run((ctx) => ctx.db.query("audit_logs").collect());
    expect(logs.some((l) => l.action === "lead.agency_fee")).toBe(true);
    expect(logs.some((l) => l.action === "placement_agency.create")).toBe(true);
  });

  it("blocks staff without access and keeps communities apart", async () => {
    const t = convexTest(schema, modules);
    const { admin, sales, cna, adminB } = await setup(t);
    const agencyId = await admin.mutation(api.placementAgencies.create, flat);

    await expect(sales.mutation(api.placementAgencies.create, flat)).rejects.toThrow(/permission/);
    expect(await cna.query(api.placementAgencies.list, {})).toBeNull();
    expect(await cna.query(api.placementAgencies.options, {})).toEqual([]);
    await expect(
      cna.mutation(api.leads.create, { firstName: "B", lastName: "C", stage: "inquiry", agencyId }),
    ).rejects.toThrow(/permission/);

    // Another community can't see, use or change A's agency
    expect((await adminB.query(api.placementAgencies.list, {}))?.agencies).toHaveLength(0);
    await expect(adminB.mutation(api.placementAgencies.update, { id: agencyId, ...flat, name: "Hijack" })).rejects.toThrow(/another community|isn't in your community/);
    await expect(
      adminB.mutation(api.leads.create, { firstName: "B", lastName: "C", stage: "inquiry", agencyId }),
    ).rejects.toThrow(/not found|isn't in your community/);
  });

  it("company-wide agencies show at every community and only corporate can change them", async () => {
    const t = convexTest(schema, modules);
    const { a, b, corp, admin, adminB } = await setup(t);
    await expect(admin.mutation(api.placementAgencies.create, { ...flat, shared: true })).rejects.toThrow(/corporate/);
    const id = await corp.mutation(api.placementAgencies.create, { ...flat, shared: true, locationId: a });
    expect((await adminB.query(api.placementAgencies.list, {}))?.agencies.map((x) => x._id)).toEqual([id]);
    expect((await corp.query(api.placementAgencies.list, { locationId: b }))?.agencies).toHaveLength(1);
    await expect(admin.mutation(api.placementAgencies.setActive, { id, isActive: false })).rejects.toThrow(/corporate/);
  });

  it("is hidden and blocked when the section is switched off", async () => {
    const t = convexTest(schema, modules);
    const { a, admin } = await setup(t);
    await t.run((ctx) => ctx.db.insert("feature_settings", { locationId: a, feature: "placement_agencies", enabled: false, updatedAt: new Date().toISOString(), updatedByName: "Test" }));
    expect(await admin.query(api.placementAgencies.list, {})).toBeNull();
    await expect(admin.mutation(api.placementAgencies.create, flat)).rejects.toThrow(/turned off/);
  });
});
