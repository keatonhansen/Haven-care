import { describe, expect, it } from "vitest";
import { allergyStatus, listAllergies } from "./allergyLogic.ts";
import { isDnrOrDni } from "./codeStatusLogic.ts";

describe("allergyStatus", () => {
  it("treats NKDA and its variants as no allergy", () => {
    for (const v of ["NKDA", "nkda", " NKDA ", "N.K.D.A.", "NKA", "No known drug allergies", "None"]) {
      expect(allergyStatus(v)).toBe("nkda");
    }
  });

  it("counts a real allergy", () => {
    expect(allergyStatus("Penicillin")).toBe("allergies");
    expect(allergyStatus("latex")).toBe("allergies");
  });

  it("counts a real allergy listed next to NKDA", () => {
    expect(allergyStatus("NKDA, Shellfish")).toBe("allergies");
    expect(listAllergies("NKDA; Shellfish")).toEqual(["Shellfish"]);
  });

  it("flags empty or placeholder entries as not recorded", () => {
    for (const v of [undefined, null, "", "   ", "N/A", "unknown", "TBD"]) {
      expect(allergyStatus(v)).toBe("not_recorded");
    }
  });

  it("lists each real allergy and drops placeholders", () => {
    expect(listAllergies("Penicillin, Sulfa drugs\nLatex")).toEqual(["Penicillin", "Sulfa drugs", "Latex"]);
    expect(listAllergies("N/A")).toEqual([]);
  });

  it("matches the 99-resident directory: 31 NKDA residents don't count", () => {
    const residents = [
      ...Array(31).fill("NKDA"),
      ...Array(14).fill("Aspirin"), ...Array(7).fill("Codeine"), ...Array(12).fill("Latex"), "latex",
      ...Array(13).fill("Penicillin"), ...Array(13).fill("Shellfish"), ...Array(8).fill("Sulfa drugs"),
    ];
    expect(residents).toHaveLength(99);
    expect(residents.filter((a) => allergyStatus(a) === "allergies")).toHaveLength(68);
  });
});

describe("isDnrOrDni", () => {
  it("counts only recorded DNR, DNI, or DNR/DNI", () => {
    expect(isDnrOrDni("dnr")).toBe(true);
    expect(isDnrOrDni("dni")).toBe(true);
    expect(isDnrOrDni("dnr_dni")).toBe(true);
  });

  it("does not count full code, comfort care, unknown, or blank", () => {
    expect(isDnrOrDni("full_code")).toBe(false);
    expect(isDnrOrDni("comfort_care")).toBe(false);
    expect(isDnrOrDni("unknown")).toBe(false);
    expect(isDnrOrDni(undefined)).toBe(false);
  });
});
