import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";

const TODAY = "2026-10-25";

async function makeUser(
  t: ReturnType<typeof convexTest>,
  subject: string,
  role: "corporate" | "nursing" | "sales",
  locationId?: Id<"locations">,
) {
  const identity = t.withIdentity({ subject, name: subject });
  await identity.mutation(api.users.updateCurrentUser, {});
  const current = await identity.query(api.users.getCurrentUser, {});
  if (!current) throw new Error("user not created");
  await t.run(async (ctx) => {
    await ctx.db.patch(current._id, { role, ...(locationId ? { locationId } : {}) });
  });
  return { identity, userId: current._id };
}

async function setup(t: ReturnType<typeof convexTest>) {
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const nurse = await makeUser(t, "nurse", "nursing", locationId);
  const leadId = await t.run((ctx) =>
    ctx.db.insert("leads", { firstName: "Jane", lastName: "Doe", stage: "moved_in", locationId, createdBy: nurse.userId }),
  );
  return { locationId, nurse, leadId };
}

function addMed(t: ReturnType<typeof convexTest>, leadId: Id<"leads">, endDate: string | undefined) {
  return t.run((ctx) =>
    ctx.db.insert("medications", {
      leadId, name: "Lisinopril", dose: "10mg", route: "oral", frequency: "daily",
      type: "scheduled", timeWindows: ["morning"], isActive: true, endDate,
    }),
  );
}

describe("data health check", () => {
  it("flags an active medication whose order ended, and fixes it in one click", async () => {
    const t = convexTest(schema, modules);
    const { nurse, leadId } = await setup(t);
    const pastId = await addMed(t, leadId, "2026-10-01");
    await addMed(t, leadId, "2026-12-01"); // future end date: not an issue

    const issues = await nurse.identity.query(api.dataHealth.listIssues, { today: TODAY });
    const medIssues = issues!.filter((i) => i.kind === "med_past_end");
    expect(medIssues).toHaveLength(1);
    expect(medIssues[0].medicationId).toBe(pastId);

    const changed = await nurse.identity.mutation(api.dataHealth.discontinueMedications, { ids: [pastId] });
    expect(changed).toBe(1);
    const after = await nurse.identity.query(api.dataHealth.listIssues, { today: TODAY });
    expect(after!.some((i) => i.kind === "med_past_end")).toBe(false);
  });

  it("flags residents missing an active care plan or completed assessment", async () => {
    const t = convexTest(schema, modules);
    const { nurse, leadId } = await setup(t);

    let issues = await nurse.identity.query(api.dataHealth.listIssues, { today: TODAY });
    expect(issues!.map((i) => i.kind)).toEqual(expect.arrayContaining(["no_care_plan", "no_assessment"]));

    await t.run(async (ctx) => {
      await ctx.db.insert("care_plans", { leadId, category: "mobility", goal: "Walk", status: "active", createdBy: nurse.userId });
      await ctx.db.insert("assessments", { leadId, assessmentType: "adl", status: "completed", createdBy: nurse.userId });
    });
    issues = await nurse.identity.query(api.dataHealth.listIssues, { today: TODAY });
    expect(issues!.some((i) => i.kind === "no_care_plan" || i.kind === "no_assessment")).toBe(false);
  });

  it("only counts the latest certificate of each type as expired", async () => {
    const t = convexTest(schema, modules);
    const { nurse } = await setup(t);
    await t.run(async (ctx) => {
      await ctx.db.insert("staff_certifications", { userId: nurse.userId, type: "cpr_first_aid", expiryDate: "2025-01-01", status: "expired", updatedBy: nurse.userId });
      await ctx.db.insert("staff_certifications", { userId: nurse.userId, type: "cpr_first_aid", expiryDate: "2027-01-01", status: "current", updatedBy: nurse.userId });
      await ctx.db.insert("staff_certifications", { userId: nurse.userId, type: "tb_test", expiryDate: "2026-01-01", status: "expired", updatedBy: nurse.userId });
    });
    const issues = await nurse.identity.query(api.dataHealth.listIssues, { today: TODAY });
    const certIssues = issues!.filter((i) => i.kind === "cert_expired");
    expect(certIssues).toHaveLength(1);
    expect(certIssues[0].title).toContain("TB test");
  });

  it("hides the check from roles without access and blocks their fixes", async () => {
    const t = convexTest(schema, modules);
    const { locationId, leadId } = await setup(t);
    const sales = await makeUser(t, "sales", "sales", locationId);
    const medId = await addMed(t, leadId, "2026-10-01");

    expect(await sales.identity.query(api.dataHealth.listIssues, { today: TODAY })).toBeNull();
    expect(await sales.identity.query(api.dataHealth.issueCount, { today: TODAY })).toBe(0);
    await expect(sales.identity.mutation(api.dataHealth.discontinueMedications, { ids: [medId] })).rejects.toThrow();
  });

  it("does not let staff at another location discontinue a resident's medication", async () => {
    const t = convexTest(schema, modules);
    const { leadId } = await setup(t);
    const otherLocation = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
    const otherNurse = await makeUser(t, "other-nurse", "nursing", otherLocation);
    const medId = await addMed(t, leadId, "2026-10-01");

    await expect(otherNurse.identity.mutation(api.dataHealth.discontinueMedications, { ids: [medId] })).rejects.toThrow(/isn't in your community/);
    const med = await t.run((ctx) => ctx.db.get(medId));
    expect(med!.isActive).toBe(true);
  });
});
