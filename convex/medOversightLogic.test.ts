import { describe, expect, it } from "vitest";
import {
  cosignState, describeDeadline, describeMedChange, dispositionMissing, fridgeInRange, medReviewDue, needsCosign,
} from "./medOversightLogic.ts";

const at = (iso: string) => new Date(iso).getTime();

describe("nurse co-sign", () => {
  it("is needed for everyone except nurses", () => {
    expect(needsCosign("med_tech")).toBe(true);
    expect(needsCosign("admin")).toBe(true);
    expect(needsCosign("corporate")).toBe(true);
    expect(needsCosign(undefined)).toBe(true);
    expect(needsCosign("nursing")).toBe(false);
    expect(needsCosign("clinical")).toBe(false);
  });
  it("is pending for 72 hours, then overdue", () => {
    const entered = "2026-10-20T08:00:00.000Z";
    expect(cosignState(entered, null, at("2026-10-23T07:59:00Z"))).toBe("pending");
    expect(cosignState(entered, null, at("2026-10-23T08:01:00Z"))).toBe("overdue");
  });
  it("tells on-time from late signatures", () => {
    const entered = "2026-10-20T08:00:00.000Z";
    expect(cosignState(entered, "2026-10-22T08:00:00Z", 0)).toBe("signed");
    expect(cosignState(entered, "2026-10-24T08:00:00Z", 0)).toBe("signed_late");
  });
  it("describes the time left", () => {
    expect(describeDeadline("2026-10-23T08:00:00Z", at("2026-10-21T06:30:00Z"))).toBe("49h 30m left");
    expect(describeDeadline("2026-10-23T08:00:00Z", at("2026-10-23T11:00:00Z"))).toBe("3h overdue");
  });
});

describe("describeMedChange", () => {
  it("lists only clinical fields that changed", () => {
    expect(describeMedChange(
      { name: "Lisinopril", dose: "5 mg", timeWindows: ["morning"], instructions: "" },
      { dose: "10 mg", timeWindows: ["morning", "bedtime"], instructions: undefined },
    )).toBe("dose 5 mg → 10 mg; times morning → morning, bedtime");
  });
  it("is empty when nothing clinical changed", () => {
    expect(describeMedChange({ dose: "5 mg", instructions: "" }, { dose: "5 mg ", instructions: " " })).toBe("");
  });
});

describe("6-month medication review", () => {
  it("is first due 6 months after move-in", () => {
    expect(medReviewDue({ moveInDate: "2026-03-01", lastReviewDate: null, today: "2026-10-25" }))
      .toMatchObject({ status: "overdue", dueDate: "2026-08-28" });
  });
  it("then runs 180 days from the last review", () => {
    expect(medReviewDue({ moveInDate: "2026-01-01", lastReviewDate: "2026-10-01", today: "2026-10-25" }))
      .toMatchObject({ status: "ok", dueDate: "2027-03-30" });
  });
  it("is missing without a move-in date or review", () => {
    expect(medReviewDue({ moveInDate: null, lastReviewDate: null, today: "2026-10-25" }).status).toBe("missing");
  });
});

describe("fridge range", () => {
  it("accepts 36 to 46 °F inclusive", () => {
    expect([35.9, 36, 41, 46, 46.1].map(fridgeInRange)).toEqual([false, true, true, true, false]);
  });
});

describe("dispositionMissing", () => {
  const base = { disposition: "returned_to_family" as const, quantity: "20 tabs", receivedBy: "Howard", witnessName: "", isControlled: false };
  it("needs a receiver unless destroyed", () => {
    expect(dispositionMissing({ ...base, receivedBy: "" })).toEqual(["Who received it"]);
    expect(dispositionMissing({ ...base, disposition: "destroyed", receivedBy: "", witnessName: "Sam" })).toEqual([]);
  });
  it("needs a witness for destruction and controlled medications", () => {
    expect(dispositionMissing({ ...base, disposition: "destroyed" })).toEqual(["Witness"]);
    expect(dispositionMissing({ ...base, isControlled: true })).toEqual(["Witness"]);
  });
});
