import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { addMonths, boardFlags, needsOrder, reviewState, validateForm, validateReview } from "./codeStatusLogic";

const TODAY = "2026-11-11";

describe("code status rules", () => {
  it("adds months and clamps short months", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-11-11", 12)).toBe("2027-11-11");
  });

  it("works out review state", () => {
    expect(reviewState(undefined, TODAY)).toBe("none");
    expect(reviewState("2026-11-10", TODAY)).toBe("overdue");
    expect(reviewState("2026-12-01", TODAY)).toBe("due_soon");
    expect(reviewState("2027-06-01", TODAY)).toBe("current");
  });

  it("requires a current provider order only for limited codes", () => {
    expect(needsOrder("full_code", [], TODAY)).toBe(false);
    expect(needsOrder("dnr", [], TODAY)).toBe(true);
    expect(needsOrder("dnr", [{ kind: "living_will" }], TODAY)).toBe(true);
    expect(needsOrder("dnr", [{ kind: "polst", expiresOn: "2026-01-01" }], TODAY)).toBe(true);
    expect(needsOrder("dnr", [{ kind: "polst" }], TODAY)).toBe(false);
  });

  it("flags residents most urgent first", () => {
    expect(boardFlags(undefined, undefined, [], TODAY)).toEqual(["not_on_file"]);
    expect(boardFlags("unknown", "2027-01-01", [], TODAY)).toEqual(["not_on_file"]);
    expect(boardFlags("dnr", "2026-01-01", [], TODAY)).toEqual(["missing_order", "overdue"]);
    expect(boardFlags("full_code", undefined, [], TODAY)).toEqual(["never_reviewed"]);
    expect(boardFlags("full_code", "2027-11-01", [], TODAY)).toEqual([]);
  });

  it("validates reviews and forms", () => {
    expect(validateReview({ nextReviewOn: TODAY, today: TODAY })).toMatch(/future/);
    expect(validateReview({ nextReviewOn: "2030-01-01", today: TODAY })).toMatch(/two years/);
    expect(validateReview({ nextReviewOn: "2027-01-01", today: TODAY })).toBeNull();
    expect(validateForm({ signedOn: "2027-01-01", today: TODAY })).toMatch(/future/);
    expect(validateForm({ signedOn: "2026-01-01", expiresOn: "2025-01-01", today: TODAY })).toMatch(/after/);
    expect(validateForm({ signedOn: "2026-01-01", today: TODAY })).toBeNull();
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const otherLocation = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const makeStaff = async (subject: string, role: "nursing" | "cna", loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return { identity, id: me!._id };
  };
  const nurse = await makeStaff("nurse", "nursing", locationId);
  const cna = await makeStaff("cna", "cna", locationId);
  const outsider = await makeStaff("out", "nursing", otherLocation);
  const leadId = await t.run((ctx) =>
    ctx.db.insert("leads", { firstName: "Bea", lastName: "Hale", stage: "moved_in", locationId, createdBy: nurse.id, unitNumber: "12" }));
  return { nurse: nurse.identity, cna: cna.identity, outsider: outsider.identity, leadId, locationId };
}

describe("code status", () => {
  it("nurses record status with a history; aides can view but not change", async () => {
    const t = convexTest(schema, modules);
    const { nurse, cna, outsider, leadId } = await setup(t);
    await nurse.mutation(api.codeStatus.review, { leadId, status: "full_code", today: TODAY });
    await nurse.mutation(api.codeStatus.review, { leadId, status: "dnr", notes: " OK to hospitalize ", confirmedWith: "Son (POA)", nextReviewOn: "2027-05-11", today: TODAY });

    const view = await cna.query(api.codeStatus.forResident, { leadId });
    expect(view?.canEdit).toBe(false);
    expect(view?.status).toBe("dnr");
    expect(view?.notes).toBe("OK to hospitalize");
    expect(view?.nextReview).toBe("2027-05-11");
    expect(view?.reviews.map((r) => [r.previousStatus, r.status])).toEqual([["full_code", "dnr"], [null, "full_code"]]);

    await expect(cna.mutation(api.codeStatus.review, { leadId, status: "full_code", today: TODAY })).rejects.toThrow(/nursing/);
    await expect(outsider.mutation(api.codeStatus.review, { leadId, status: "full_code", today: TODAY })).rejects.toThrow(/access|isn't in your community/);
    expect(await outsider.query(api.codeStatus.forResident, { leadId })).toBeNull();
  });

  it("a new POLST replaces the old one and clears the missing-order flag", async () => {
    const t = convexTest(schema, modules);
    const { nurse, leadId, locationId } = await setup(t);
    await nurse.mutation(api.codeStatus.review, { leadId, status: "dnr", today: TODAY });
    let board = await nurse.query(api.codeStatus.board, { locationId, today: TODAY });
    expect(board?.rows[0].flags).toContain("missing_order");

    const base = { leadId, kind: "polst" as const, replacePrevious: true, today: TODAY };
    await nurse.mutation(api.codeStatus.addForm, { ...base, signedOn: "2025-01-01" });
    await nurse.mutation(api.codeStatus.addForm, { ...base, signedOn: "2026-10-01", physicianName: "Dr. Lee" });
    const view = await nurse.query(api.codeStatus.forResident, { leadId });
    expect(view?.forms.filter((f) => f.active).map((f) => f.signedOn)).toEqual(["2026-10-01"]);

    board = await nurse.query(api.codeStatus.board, { locationId, today: TODAY });
    expect(board?.rows[0].flags).not.toContain("missing_order");
    expect(board?.rows[0].formKinds).toEqual(["polst"]);
  });
});
