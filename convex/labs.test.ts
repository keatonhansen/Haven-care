import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { autoFlag, labState, numericValue, resolveComponents, validateOrder } from "./labsLogic";

const TODAY = "2026-11-12";

describe("lab rules", () => {
  it("reads numbers out of result values", () => {
    expect(numericValue("4.2")).toBe(4.2);
    expect(numericValue("1,250")).toBe(1250);
    expect(numericValue("<0.5")).toBe(0.5);
    expect(numericValue("Negative")).toBeNull();
  });

  it("flags values outside the lab's range", () => {
    expect(autoFlag("5.8", 3.5, 5.1)).toBe("high");
    expect(autoFlag("3.1", 3.5, 5.1)).toBe("low");
    expect(autoFlag("4.0", 3.5, 5.1)).toBe("normal");
    expect(autoFlag("Positive", undefined, undefined)).toBe("normal");
  });

  it("keeps a flag staff chose and rejects bad lines", () => {
    const ok = resolveComponents([{ name: "Culture", value: "E. coli", flag: "abnormal" }, { name: "K", value: "6", low: 3.5, high: 5.1 }]);
    expect("components" in ok && ok.components.map((c) => c.flag)).toEqual(["abnormal", "high"]);
    expect(resolveComponents([])).toEqual({ problem: expect.stringMatching(/at least one/) });
    expect(resolveComponents([{ name: "K", value: "" }])).toEqual({ problem: expect.stringMatching(/value/) });
    expect(resolveComponents([{ name: "K", value: "4", low: 6, high: 3 }])).toEqual({ problem: expect.stringMatching(/range/) });
  });

  it("validates order dates", () => {
    expect(validateOrder({ testName: "CBC", orderedOn: TODAY, dueOn: "2026-11-10", today: TODAY })).toMatch(/after/);
    expect(validateOrder({ testName: " ", orderedOn: TODAY, dueOn: TODAY, today: TODAY })).toMatch(/name/);
    expect(validateOrder({ testName: "CBC", orderedOn: "2026-12-01", dueOn: "2026-12-02", today: TODAY })).toMatch(/future/);
    expect(validateOrder({ testName: "CBC", orderedOn: TODAY, dueOn: "2026-11-20", today: TODAY })).toBeNull();
  });

  it("works out where a lab stands", () => {
    expect(labState({ status: "pending", dueOn: "2026-11-11" }, TODAY)).toBe("overdue");
    expect(labState({ status: "pending", dueOn: "2026-11-14" }, TODAY)).toBe("due_soon");
    expect(labState({ status: "pending", dueOn: "2026-12-01" }, TODAY)).toBe("pending");
    expect(labState({ status: "resulted", dueOn: TODAY, abnormal: true }, TODAY)).toBe("needs_review");
    expect(labState({ status: "resulted", dueOn: TODAY, abnormal: true, reviewedAt: "x" }, TODAY)).toBe("reviewed");
    expect(labState({ status: "resulted", dueOn: TODAY }, TODAY)).toBe("normal");
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const other = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, role: "nursing" | "med_tech" | "cna" | "dining", loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return { identity, id: me!._id };
  };
  const nurse = await make("nurse", "nursing", locationId);
  const medTech = await make("mt", "med_tech", locationId);
  const cna = await make("cna", "cna", locationId);
  const cook = await make("cook", "dining", locationId);
  const outsider = await make("out", "nursing", other);
  const leadId = await t.run((ctx) =>
    ctx.db.insert("leads", { firstName: "Bea", lastName: "Hale", stage: "moved_in", locationId, createdBy: nurse.id }));
  return { nurse, medTech, cna, cook, outsider, leadId, locationId };
}

describe("lab results", () => {
  it("abnormal results go to review and alert the nurse; normal ones finish", async () => {
    const t = convexTest(schema, modules);
    const { nurse, medTech, leadId, locationId } = await setup(t);
    const base = { leadId, orderedOn: TODAY, dueOn: "2026-11-15", today: TODAY };
    const bmp = await medTech.identity.mutation(api.labs.order, { ...base, testName: "BMP", orderedBy: "Dr. Lee" });
    const tsh = await medTech.identity.mutation(api.labs.order, { ...base, testName: "TSH" });

    let board = await nurse.identity.query(api.labs.board, { locationId });
    expect(board?.pending.map((l) => l.testName).sort()).toEqual(["BMP", "TSH"]);

    const res = await medTech.identity.mutation(api.labs.recordResult, {
      id: bmp, resultedOn: TODAY, today: TODAY,
      components: [{ name: "Potassium", value: "5.9", unit: "mmol/L", low: 3.5, high: 5.1 }, { name: "Sodium", value: "139", low: 135, high: 145 }],
    });
    expect(res).toEqual({ abnormal: true, critical: false });
    await medTech.identity.mutation(api.labs.recordResult, { id: tsh, resultedOn: TODAY, today: TODAY, components: [{ name: "TSH", value: "2.1", low: 0.4, high: 4.5 }] });

    board = await nurse.identity.query(api.labs.board, { locationId });
    expect(board?.pending).toHaveLength(0);
    expect(board?.review.map((l) => l.testName)).toEqual(["BMP"]);
    expect(board?.review[0].components[0].flag).toBe("high");

    const alerts = await t.run((ctx) => ctx.db.query("notifications").withIndex("by_user", (q) => q.eq("userId", nurse.id)).collect());
    expect(alerts.map((a) => a.type)).toEqual(["lab_abnormal"]);
    expect(alerts[0].body).toMatch(/Potassium high/);
    const medTechAlerts = await t.run((ctx) => ctx.db.query("notifications").withIndex("by_user", (q) => q.eq("userId", medTech.id)).collect());
    expect(medTechAlerts).toHaveLength(0);

    await expect(medTech.identity.mutation(api.labs.review, { id: bmp, note: "Called Dr. Lee", providerNotified: true })).rejects.toThrow(/nursing/);
    await expect(nurse.identity.mutation(api.labs.review, { id: bmp, note: " ", providerNotified: true })).rejects.toThrow(/Note/);
    await nurse.identity.mutation(api.labs.review, { id: bmp, note: "Called Dr. Lee, recheck in 1 week", providerNotified: true });

    board = await nurse.identity.query(api.labs.board, { locationId });
    expect(board?.review).toHaveLength(0);
    const recent = await nurse.identity.query(api.labs.recent, { locationId, paginationOpts: { numItems: 10, cursor: null } });
    expect(recent.page.map((l) => l.testName).sort()).toEqual(["BMP", "TSH"]);
    await expect(medTech.identity.mutation(api.labs.recordResult, { id: tsh, resultedOn: TODAY, today: TODAY, components: [{ name: "TSH", value: "1" }] }))
      .rejects.toThrow(/already/);
  });

  it("aides can see labs but not change them; other roles and communities can't see them", async () => {
    const t = convexTest(schema, modules);
    const { nurse, cna, cook, outsider, leadId, locationId } = await setup(t);
    const id = await nurse.identity.mutation(api.labs.order, { leadId, testName: "CBC", orderedOn: TODAY, dueOn: TODAY, today: TODAY });

    const view = await cna.identity.query(api.labs.forResident, { leadId });
    expect(view?.canEdit).toBe(false);
    expect(view?.labs.map((l) => l.testName)).toEqual(["CBC"]);
    await expect(cna.identity.mutation(api.labs.cancel, { id, reason: "x" })).rejects.toThrow(/permission/);

    expect(await cook.identity.query(api.labs.forResident, { leadId })).toBeNull();
    expect(await outsider.identity.query(api.labs.forResident, { leadId })).toBeNull();
    expect(await outsider.identity.query(api.labs.board, { locationId })).toBeNull();
    await expect(outsider.identity.mutation(api.labs.order, { leadId, testName: "CBC", orderedOn: TODAY, dueOn: TODAY, today: TODAY })).rejects.toThrow(/access|isn't in your community/);

    await nurse.identity.mutation(api.labs.cancel, { id, reason: "Provider discontinued" });
    const after = await nurse.identity.query(api.labs.forResident, { leadId });
    expect(after?.labs[0].status).toBe("cancelled");
  });

  it("only links physician orders for the same resident and is blocked when the section is off", async () => {
    const t = convexTest(schema, modules);
    const { nurse, leadId, locationId } = await setup(t);
    const otherLead = await t.run((ctx) => ctx.db.insert("leads", { firstName: "Al", lastName: "Fox", stage: "moved_in", locationId, createdBy: nurse.id }));
    const poId = await t.run((ctx) => ctx.db.insert("physician_orders", {
      source: "staff", physicianName: "Dr. Lee", residentFirstName: "Al", residentLastName: "Fox", leadId: otherLead,
      medicationName: "Warfarin", dose: "5 mg", route: "oral", frequency: "daily", type: "scheduled", status: "processing", submittedAt: "2026-11-01T00:00:00Z", locationId,
    }));
    await expect(nurse.identity.mutation(api.labs.order, { leadId, testName: "INR", orderedOn: TODAY, dueOn: TODAY, today: TODAY, physicianOrderId: poId }))
      .rejects.toThrow(/isn't for this resident/);

    await t.run((ctx) => ctx.db.insert("feature_settings", { locationId, feature: "labs", enabled: false, updatedAt: TODAY, updatedByName: "x" }));
    await expect(nurse.identity.mutation(api.labs.order, { leadId, testName: "INR", orderedOn: TODAY, dueOn: TODAY, today: TODAY })).rejects.toThrow(/turned off/);
    expect(await nurse.identity.query(api.labs.board, { locationId })).toBeNull();
  });
});
