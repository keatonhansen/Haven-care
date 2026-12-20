import { describe, expect, it } from "vitest";
import { CORE_COMPETENCIES, INSERVICE_TOPICS, ORIENTATION_ITEMS, adminCeRequirement, evaluateStaff, tbRequirement, type Evidence } from "./trainingLogic.ts";

const ev = (over: Partial<Evidence>): Evidence => ({ kind: "inservice", date: "2026-01-01", topics: [], competencies: [], orientationItems: [], ...over });
const req = (r: ReturnType<typeof evaluateStaff>, key: string) => r.requirements.find((x) => x.key === key);
const allOrientation = ev({ kind: "orientation", date: "2026-02-10", orientationItems: ORIENTATION_ITEMS.map((i) => i.key) });

describe("orientation", () => {
  it("is not yet due inside 30 days of hire", () => {
    const r = evaluateStaff({ role: "housekeeper", hireDate: "2026-10-10", today: "2026-10-25", evidence: [], hasHealthEval: true });
    expect(req(r, "orientation")?.status).toBe("not_yet_due");
  });
  it("is overdue after 30 days with a topic missing", () => {
    const partial = ev({ kind: "orientation", date: "2026-09-05", orientationItems: ["ethics_rights"] });
    const r = evaluateStaff({ role: "housekeeper", hireDate: "2026-09-01", today: "2026-10-25", evidence: [partial], hasHealthEval: true });
    expect(req(r, "orientation")?.status).toBe("overdue");
    expect(req(r, "orientation")?.detail).toContain("1 of 6");
  });
  it("is missing with no hire date", () => {
    const r = evaluateStaff({ role: "housekeeper", hireDate: null, today: "2026-10-25", evidence: [], hasHealthEval: true });
    expect(req(r, "orientation")?.status).toBe("missing");
  });
});

describe("one-on-one hours", () => {
  it("counts hours across sessions for direct care", () => {
    const sessions = [ev({ kind: "one_on_one", hours: 8 }), ev({ kind: "one_on_one", hours: 8 })];
    const r = evaluateStaff({ role: "med_tech", hireDate: "2026-01-01", today: "2026-10-25", evidence: sessions, hasHealthEval: true });
    expect(req(r, "one_on_one")?.status).toBe("complete");
  });
  it("exempts certified nurse aides", () => {
    const r = evaluateStaff({ role: "cna", hireDate: "2026-01-01", today: "2026-10-25", evidence: [], hasHealthEval: true });
    expect(req(r, "one_on_one")?.status).toBe("not_applicable");
  });
  it("is not required for non direct-care roles", () => {
    const r = evaluateStaff({ role: "dining", hireDate: "2026-01-01", today: "2026-10-25", evidence: [], hasHealthEval: true });
    expect(req(r, "one_on_one")).toBeUndefined();
  });
});

describe("annual items", () => {
  it("expire a year after they were done", () => {
    const comp = ev({ kind: "competency", date: "2025-10-01", competencies: CORE_COMPETENCIES.map((c) => c.key) });
    const r = evaluateStaff({ role: "dining", hireDate: "2025-09-01", today: "2026-10-25", evidence: [allOrientation, comp], hasHealthEval: true });
    expect(req(r, "competencies")?.status).toBe("overdue");
  });
  it("warn when a renewal is due within 30 days", () => {
    const svc = ev({ date: "2025-11-10", topics: INSERVICE_TOPICS.map((t) => t.key) });
    const r = evaluateStaff({ role: "dining", hireDate: "2024-01-01", today: "2026-10-25", evidence: [svc], hasHealthEval: true });
    expect(req(r, "inservice")?.status).toBe("due_soon");
  });
  it("give new hires their first year for in-service", () => {
    const r = evaluateStaff({ role: "dining", hireDate: "2026-06-01", today: "2026-10-25", evidence: [], hasHealthEval: true });
    expect(req(r, "inservice")?.status).toBe("not_yet_due");
  });
  it("ignore records dated in the future", () => {
    const svc = ev({ date: "2026-12-01", topics: ["first_aid"] });
    const r = evaluateStaff({ role: "dining", hireDate: "2024-01-01", today: "2026-10-25", evidence: [svc], hasHealthEval: true });
    expect(r.topics.find((t) => t.key === "first_aid")?.status).toBe("overdue");
  });
});

describe("overall", () => {
  it("is complete when everything is current", () => {
    const evidence = [
      allOrientation,
      ev({ kind: "competency", date: "2026-08-01", competencies: CORE_COMPETENCIES.map((c) => c.key) }),
      ev({ date: "2026-08-01", topics: INSERVICE_TOPICS.map((t) => t.key) }),
    ];
    const r = evaluateStaff({ role: "dining", hireDate: "2026-02-01", today: "2026-10-25", evidence, hasHealthEval: true, tbTestDate: "2026-02-05" });
    expect(r.status).toBe("complete");
  });
  it("flags a missing health evaluation", () => {
    const r = evaluateStaff({ role: "dining", hireDate: "2026-10-20", today: "2026-10-25", evidence: [], hasHealthEval: false });
    expect(r.status).toBe("missing");
  });
  it("requires 4 administrator hours including dementia", () => {
    const noDementia = ev({ kind: "competency", date: "2026-05-01", hours: 5, competencies: ["safety"] });
    const r = evaluateStaff({ role: "admin", hireDate: "2024-01-01", today: "2026-10-25", evidence: [noDementia], hasHealthEval: true });
    expect(req(r, "admin_hours")?.status).toBe("missing");
  });
});

describe("TB test", () => {
  it("is due two weeks after hire and overdue after", () => {
    expect(tbRequirement("2026-10-20", null, false, "2026-10-25")).toMatchObject({ status: "due_soon", dueDate: "2026-11-03" });
    expect(tbRequirement("2026-10-01", null, false, "2026-10-25").status).toBe("overdue");
  });
  it("is complete once tested, noting a late test", () => {
    expect(tbRequirement("2026-10-01", "2026-10-05", false, "2026-10-25").detail).not.toMatch(/later/);
    expect(tbRequirement("2026-10-01", "2026-10-20", false, "2026-10-25").detail).toMatch(/later than 2 weeks/);
  });
  it("exempts a known positive reaction", () => {
    expect(tbRequirement("2026-10-01", null, true, "2026-10-25").status).toBe("not_applicable");
  });
});

describe("administrator continuing education", () => {
  it("needs 6 hours in a year, 5 of them in person", () => {
    const online = ev({ kind: "admin_ce", date: "2026-06-01", hours: 6, online: true });
    expect(adminCeRequirement([online], "2026-10-25").status).toBe("missing");
    const mixed = [ev({ kind: "admin_ce", date: "2026-06-01", hours: 5 }), ev({ kind: "admin_ce", date: "2026-07-01", hours: 1, online: true })];
    expect(adminCeRequirement(mixed, "2026-10-25").status).toBe("complete");
  });
  it("only counts the last 12 months and appears only for administrators", () => {
    expect(adminCeRequirement([ev({ kind: "admin_ce", date: "2025-09-01", hours: 8 })], "2026-10-25").status).toBe("missing");
    const r = evaluateStaff({ role: "dining", hireDate: "2024-01-01", today: "2026-10-25", evidence: [], hasHealthEval: true });
    expect(req(r, "admin_ce")).toBeUndefined();
    expect(req(evaluateStaff({ role: "admin", hireDate: "2024-01-01", today: "2026-10-25", evidence: [], hasHealthEval: true }), "admin_ce")).toBeDefined();
  });
});
