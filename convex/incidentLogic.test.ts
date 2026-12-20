import { describe, expect, it } from "vitest";
import {
  investigationSteps,
  normalizePlace,
  overdueActionCount,
  repeatFallers,
  signOffBlockers,
  summarizeFalls,
} from "./incidentLogic.ts";

describe("investigationSteps", () => {
  it("skips the notification step for facility-wide incidents", () => {
    const r = investigationSteps({}, []);
    expect(r.steps.notifications).toBe(true);
    expect(r.completed).toBe(1);
  });

  it("requires both family and physician notifications for a resident incident", () => {
    const base = { leadId: "lead1", familyNotifiedAt: "2026-10-01T10:00:00Z" };
    expect(investigationSteps(base, []).steps.notifications).toBe(false);
    expect(investigationSteps({ ...base, physicianNotifiedAt: "2026-10-01T11:00:00Z" }, []).steps.notifications).toBe(true);
  });

  it("treats whitespace root cause as missing and needs all actions done", () => {
    const r = investigationSteps({ rootCause: "  " }, [{ done: true }, { done: false }]);
    expect(r.steps.root_cause).toBe(false);
    expect(r.steps.actions).toBe(false);
  });

  it("counts every step when fully complete", () => {
    const r = investigationSteps(
      { leadId: "l", familyNotifiedAt: "x", physicianNotifiedAt: "y", rootCause: "No walker", signedOffAt: "z" },
      [{ done: true }],
    );
    expect(r.completed).toBe(4);
  });
});

describe("signOffBlockers", () => {
  it("lists every missing step", () => {
    expect(signOffBlockers({ leadId: "l" }, [])).toEqual([
      "Record family and physician notification",
      "Write the root cause",
      "Add at least one corrective action",
    ]);
  });

  it("asks to finish open actions", () => {
    expect(signOffBlockers({ rootCause: "x" }, [{ done: false }])).toEqual(["Finish all corrective actions"]);
  });

  it("is empty when ready", () => {
    expect(signOffBlockers({ rootCause: "x" }, [{ done: true }])).toEqual([]);
  });
});

describe("overdueActionCount", () => {
  it("counts only undone actions with a past due date", () => {
    const actions = [
      { done: false, dueDate: "2026-10-01" },
      { done: true, dueDate: "2026-10-01" },
      { done: false, dueDate: "2026-10-25" },
      { done: false },
    ];
    expect(overdueActionCount(actions, "2026-10-25")).toBe(1);
  });
});

describe("summarizeFalls", () => {
  it("buckets by hour, shift, weekday and place", () => {
    const s = summarizeFalls([
      { leadId: "a", residentName: "Merla Doe", incidentDate: "2026-10-25", incidentTime: "02:15", location: "Room 102", injuryOccurred: true },
      { leadId: "a", residentName: "Merla Doe", incidentDate: "2026-10-26", incidentTime: "18:00", location: " room  102 " },
      { residentName: "Visitor", incidentDate: "2026-10-27", location: "Lobby" },
    ]);
    expect(s.total).toBe(3);
    expect(s.injuries).toBe(1);
    expect(s.unknownTime).toBe(1);
    expect(s.byHour[2].count).toBe(1);
    expect(s.byBlock.find((b) => b.key === "night")?.count).toBe(1);
    expect(s.byBlock.find((b) => b.key === "evening")?.count).toBe(1);
    // 2026-10-25 is a Sunday
    expect(s.byWeekday[0]).toEqual({ day: "Sun", count: 1 });
    expect(s.topPlaces[0]).toEqual({ label: "Room 102", count: 2 });
    expect(s.topResidents[0]).toMatchObject({ leadId: "a", count: 2, injuries: 1 });
  });

  it("ignores invalid times", () => {
    expect(summarizeFalls([{ incidentDate: "2026-10-25", incidentTime: "25:00" }]).unknownTime).toBe(1);
  });
});

describe("normalizePlace", () => {
  it("returns null for blank input", () => {
    expect(normalizePlace("   ")).toBeNull();
    expect(normalizePlace(undefined)).toBeNull();
  });
});

describe("repeatFallers", () => {
  it("flags residents at or above the threshold", () => {
    const r = repeatFallers([{ leadId: "a" }, { leadId: "a" }, { leadId: "b" }, {}]);
    expect([...r]).toEqual([["a", 2]]);
  });
});
