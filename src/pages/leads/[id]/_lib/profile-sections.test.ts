import { describe, expect, it } from "vitest";
import { SECTIONS, availableSections, groupOf, resolveSection, type SectionContext } from "./profile-sections.ts";

const resident: SectionContext = { stage: "moved_in", vaccinesOn: true, trustOn: true, canSeeAudit: true };
const prospect: SectionContext = { stage: "tour", vaccinesOn: true, trustOn: false, canSeeAudit: false };

// Every tab the old profile had, so a link from anywhere in the app still opens it
const OLD_TABS = [
  "profile", "life_story", "welcome", "poa", "notes", "documents", "signatures", "recordings", "services",
  "appointments", "assessments", "incidents", "tasks", "emergency", "medical", "insurance", "onboarding",
  "family", "billing", "trust", "clinical_notes", "belongings", "move_out", "ecp", "dining", "medications",
  "vitals", "vaccines", "care_plans", "service_plan",
];

describe("resolveSection", () => {
  it("opens every old tab name on the matching section for a resident", () => {
    for (const tab of OLD_TABS) {
      const expected = tab === "profile" ? "overview" : tab;
      expect(resolveSection(tab, resident), tab).toBe(expected);
    }
  });

  it("puts care items under Care, contacts under Family, and records under History", () => {
    expect(["care_plans", "medications", "assessments", "vitals", "dining", "incidents"].map((k) => groupOf(resolveSection(k, resident)))).toEqual(
      Array(6).fill("care"),
    );
    expect(groupOf(resolveSection("poa", resident))).toBe("contacts");
    expect(groupOf(resolveSection("emergency", resident))).toBe("contacts");
    expect(groupOf(resolveSection("notes", resident))).toBe("history");
    expect(groupOf(resolveSection("documents", resident))).toBe("documents");
  });

  it("lands on the Overview with no tab or an unknown one", () => {
    expect(resolveSection(null, resident)).toBe("overview");
    expect(resolveSection("does_not_exist", resident)).toBe("overview");
  });

  it("opens a group's first section from a group name", () => {
    expect(resolveSection("care", resident)).toBe("care_plans");
    expect(resolveSection("history", resident)).toBe("notes");
  });

  it("falls back inside the same tab when a section doesn't apply", () => {
    // Prospects have no medication list, so the Care link opens the first Care section they do have
    expect(resolveSection("medications", prospect)).toBe("medical");
    // Personal funds is off for this community, so stay on Family & contacts
    expect(groupOf(resolveSection("trust", prospect))).toBe("contacts");
    // The audit log is for admins only
    expect(resolveSection("audit", prospect)).toBe("notes");
  });
});

describe("grouping", () => {
  it("has exactly five tabs and keeps every section reachable for a current resident", () => {
    const groups = new Set(SECTIONS.map((s) => s.group));
    expect(groups.size).toBe(5);
    expect(availableSections(resident).length).toBe(SECTIONS.length);
  });
});
