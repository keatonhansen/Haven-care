import { describe, expect, it } from "vitest";
import {
  grievanceDue, isGrievanceOverdue, meetingProblem, meetingStatus, quarterOf, quarterRange, recentQuarters, reviewStatus,
  summarizeQuarter,
} from "./qaLogic.ts";

describe("quarters", () => {
  it("finds the quarter and its calendar range", () => {
    expect(quarterOf("2026-10-25")).toBe("2026-Q4");
    expect(quarterOf("2026-03-31")).toBe("2026-Q1");
    expect(quarterRange("2026-Q1")).toEqual({ start: "2026-01-01", end: "2026-03-31" });
    expect(quarterRange("2028-Q1").end).toBe("2028-03-31");
    expect(quarterRange("2026-Q3")).toEqual({ start: "2026-07-01", end: "2026-09-30" });
  });
  it("lists recent quarters across a year boundary", () => {
    expect(recentQuarters("2026-02-10", 3)).toEqual(["2026-Q1", "2025-Q4", "2025-Q3"]);
  });
});

describe("reviewStatus", () => {
  it("is in progress during the quarter, due for 30 days after, then overdue", () => {
    expect(reviewStatus("2026-Q3", "2026-09-30", false)).toBe("in_progress");
    expect(reviewStatus("2026-Q3", "2026-10-01", false)).toBe("due");
    expect(reviewStatus("2026-Q3", "2026-10-30", false)).toBe("due");
    expect(reviewStatus("2026-Q3", "2026-10-31", false)).toBe("overdue");
    expect(reviewStatus("2026-Q3", "2027-01-01", true)).toBe("signed");
  });
});

describe("QA committee", () => {
  it("flags a quarter with no meeting once it ends", () => {
    expect(meetingStatus("2026-Q3", "2026-09-15", false)).toBe("due");
    expect(meetingStatus("2026-Q3", "2026-10-01", false)).toBe("missed");
    expect(meetingStatus("2026-Q3", "2026-10-01", true)).toBe("held");
  });
  it("needs the administrator and a health care professional", () => {
    const m = { administratorName: "Ann", healthProfessionalName: "Rita RN", topics: "Falls" };
    expect(meetingProblem(m)).toBeNull();
    expect(meetingProblem({ ...m, healthProfessionalName: " " })).toMatch(/health care professional/);
    expect(meetingProblem({ ...m, administratorName: "" })).toMatch(/administrator/);
  });
});

describe("summarizeQuarter", () => {
  it("counts medication errors, injuries, state-reportable and open work", () => {
    const s = summarizeQuarter(
      [
        { incidentType: "medication_error", severity: "low", status: "closed", signedOffAt: "x" },
        { incidentType: "medication_error", severity: "low", status: "open" },
        { incidentType: "fall", severity: "high", status: "open", injuryOccurred: true },
        { incidentType: "abuse_neglect", severity: "high", status: "open" },
      ],
      [{ done: true }, { done: false }],
    );
    expect(s).toMatchObject({ total: 4, medicationErrors: 2, injuries: 1, stateReportable: 1, notSignedOff: 3, openActions: 1 });
    expect(s.byType[0]).toMatchObject({ type: "medication_error", count: 2 });
  });
});

describe("grievances", () => {
  it("is overdue after 7 days unless resolved", () => {
    expect(grievanceDue("2026-10-01")).toBe("2026-10-08");
    expect(isGrievanceOverdue({ status: "open", receivedDate: "2026-10-01" }, "2026-10-08")).toBe(false);
    expect(isGrievanceOverdue({ status: "investigating", receivedDate: "2026-10-01" }, "2026-10-09")).toBe(true);
    expect(isGrievanceOverdue({ status: "resolved", receivedDate: "2026-10-01" }, "2026-12-01")).toBe(false);
  });
});
