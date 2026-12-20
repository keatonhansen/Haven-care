import { describe, expect, it } from "vitest";
import { allergyMatches } from "./allergyLogic";
import { orderStoppedOn } from "./medRulesLogic";

describe("orderStoppedOn (rule 2.3: no dose on a stopped order)", () => {
  const med = { name: "Lisinopril", isActive: true, startDate: "2026-10-05", endDate: "2026-10-20" };
  it("allows a dose inside the order's dates", () => {
    expect(orderStoppedOn(med, "2026-10-05")).toBeNull();
    expect(orderStoppedOn(med, "2026-10-20")).toBeNull();
    expect(orderStoppedOn({ name: "Tylenol", isActive: true }, "2026-10-01")).toBeNull();
  });
  it("refuses a discontinued order, one not started yet, and one past its end date", () => {
    expect(orderStoppedOn({ ...med, isActive: false }, "2026-10-10")).toMatch(/discontinued/);
    expect(orderStoppedOn(med, "2026-10-04")).toMatch(/doesn't start until 2026-10-05/);
    expect(orderStoppedOn(med, "2026-10-21")).toMatch(/ended on 2026-10-20/);
  });
  it("ignores dates it can't read rather than guessing", () => {
    expect(orderStoppedOn({ ...med, startDate: "next week" }, "2026-10-01")).toBeNull();
  });
});

describe("allergyMatches (rule 2.6: allergy check on new orders)", () => {
  const names = (med: string, allergies: string) => allergyMatches(med, allergies).map((h) => h.allergy);

  it("matches the same drug whatever the case, strength or extra words", () => {
    expect(names("Codeine 30 mg", "codeine")).toEqual(["codeine"]);
    expect(names("Tylenol with Codeine #3", "Codeine - nausea")).toEqual(["Codeine - nausea"]);
    expect(names("MORPHINE ER", "Latex, morphine (hives)")).toEqual(["morphine (hives)"]);
  });

  it("matches a few common drug classes", () => {
    expect(allergyMatches("Amoxicillin 500 mg", "Penicillin (rash)")).toEqual([{ allergy: "Penicillin (rash)", why: "penicillin class" }]);
    expect(names("Augmentin", "PCN")).toEqual(["PCN"]);
    expect(names("Bactrim DS", "Sulfa drugs")).toEqual(["Sulfa drugs"]);
    expect(names("Ibuprofen 400 mg", "NSAIDs")).toEqual(["NSAIDs"]);
    expect(names("Cephalexin", "cephalosporins")).toEqual(["cephalosporins"]);
  });

  it("doesn't flag NKDA, unrelated allergies or the reaction words", () => {
    expect(allergyMatches("Amoxicillin", "NKDA")).toEqual([]);
    expect(allergyMatches("Amoxicillin", "")).toEqual([]);
    expect(allergyMatches("Lisinopril 10 mg", "Penicillin (rash), Shellfish, Latex")).toEqual([]);
    expect(allergyMatches("Hydrocortisone cream", "Penicillin (rash)")).toEqual([]);
  });

  it("lists every allergy that matches", () => {
    expect(names("Amoxicillin", "Penicillin; amoxicillin (anaphylaxis)")).toEqual(["Penicillin", "amoxicillin (anaphylaxis)"]);
  });
});
