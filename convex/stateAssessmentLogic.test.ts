import { describe, expect, it } from "vitest";
import {
  ADL_ITEMS, NURSING_TASKS, STATE_AREAS, areasComplete, assessmentDue, emptyDraft, missingForSigning, type AssessmentDraft,
} from "./stateAssessmentLogic.ts";

function completeDraft(): AssessmentDraft {
  const d = emptyDraft("2026-10-25", "initial");
  d.levels = { communication: "independent", decisions: "assistance", ...Object.fromEntries(ADL_ITEMS.map((i) => [i.key, "assistance" as const])) };
  d.narratives = Object.fromEntries(STATE_AREAS.map((a) => [a.narrative, "Noted"]));
  d.continence = "bowel_bladder";
  d.medicationLevel = "staff";
  d.nursingTasks = Object.fromEntries(NURSING_TASKS.map((t) => [t.key, "not_applicable" as const]));
  d.sideRail = "none";
  d.weightLbs = 150;
  d.criteria = "type_ii";
  return d;
}

describe("missingForSigning", () => {
  it("is empty for a complete assessment", () => {
    expect(missingForSigning(completeDraft())).toEqual([]);
    expect(areasComplete(completeDraft())).toBe(12);
  });

  it("lists every state area on a blank form plus the criteria statement", () => {
    const missing = missingForSigning(emptyDraft("2026-10-25", "initial"));
    expect(missing).toHaveLength(13);
    expect(missing[0]).toBe("(a) Ability to communicate");
  });

  it("requires every ADL to be scored", () => {
    const d = completeDraft();
    delete d.levels.transfers;
    expect(missingForSigning(d)).toEqual(["(i) Physical functioning and ADLs"]);
  });

  it("requires who handles each nursing task", () => {
    const d = completeDraft();
    delete d.nursingTasks.insulin;
    expect(missingForSigning(d)).toEqual(["(k) Special treatments and procedures"]);
  });

  it("requires the cognitive and entrapment checks when a side rail is used", () => {
    const d = { ...completeDraft(), sideRail: "half_rail" as const };
    expect(missingForSigning(d)).toEqual(["Side rail: cognitive ability to use it", "Side rail: bed entrapment risk check"]);
    expect(missingForSigning({ ...d, sideRailCognitiveOk: true, sideRailEntrapmentChecked: true })).toEqual([]);
  });

  it("requires a family waiver when family gives medications", () => {
    const d = { ...completeDraft(), medicationLevel: "family" as const };
    expect(missingForSigning(d)).toEqual(["Family medication waiver on file"]);
    expect(missingForSigning({ ...d, familyWaiverOnFile: true })).toEqual([]);
  });

  it("treats whitespace-only narratives as missing", () => {
    const d = completeDraft();
    d.narratives.mood = "   ";
    expect(missingForSigning(d)).toEqual(["(h) Mood and behavior patterns"]);
  });
});

describe("assessmentDue", () => {
  it("is missing with no assessment and no move-in date", () => {
    expect(assessmentDue({ moveInDate: null, latestSignedDate: null, today: "2026-10-25" }).status).toBe("missing");
  });

  it("is overdue when the resident moved in without one", () => {
    const r = assessmentDue({ moveInDate: "2026-10-01", latestSignedDate: null, today: "2026-10-25" });
    expect(r.status).toBe("overdue");
    expect(r.dueDate).toBe("2026-10-01");
  });

  it("is due soon before an upcoming move-in", () => {
    expect(assessmentDue({ moveInDate: "2026-11-01", latestSignedDate: null, today: "2026-10-25" }).status).toBe("due_soon");
  });

  it("is due 180 days after the last signed assessment", () => {
    const r = assessmentDue({ moveInDate: "2025-01-01", latestSignedDate: "2026-06-01", today: "2026-10-25" });
    expect(r.dueDate).toBe("2026-11-28");
    expect(r.status).toBe("ok");
    expect(assessmentDue({ moveInDate: null, latestSignedDate: "2026-04-01", today: "2026-10-25" }).status).toBe("overdue");
  });
});
