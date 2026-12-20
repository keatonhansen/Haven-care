import { describe, expect, it } from "vitest";
import {
  credentialStatus, drillItems, hourDeadlineStatus, readinessScore, scoreTone, sortItems, staffItems, type ReadinessItem,
} from "./surveyReadinessLogic.ts";

const it_ = (status: ReadinessItem["status"], area: ReadinessItem["area"] = "assessments", dueDate: string | null = "2026-12-20"): ReadinessItem => ({
  key: `${area}:${status}:${dueDate}`, area, owner: "nursing", title: "x", detail: "", status, dueDate, link: "/",
});

describe("drills", () => {
  it("wants a fire drill on each shift every quarter", () => {
    const items = drillItems([{ drillType: "fire", drillDate: "2026-10-05", shift: "day" }], "2026-12-17");
    const q4 = items.filter((i) => i.key.startsWith("fire:2026Q4"));
    expect(q4.map((i) => i.status)).toEqual(["ok", "due_soon", "due_soon"]);
    // Last quarter had no drills, so all three shifts are overdue
    expect(items.filter((i) => i.key.startsWith("fire:2026Q3")).every((i) => i.status === "overdue")).toBe(true);
  });

  it("counts an all-shift drill for every shift and hides a covered past quarter", () => {
    const items = drillItems([
      { drillType: "fire", drillDate: "2026-08-01", shift: "all" },
      { drillType: "fire", drillDate: "2026-11-01", shift: "all" },
    ], "2026-12-17");
    expect(items.filter((i) => i.key.startsWith("fire:")).map((i) => i.status)).toEqual(["ok", "ok", "ok"]);
  });

  it("wants a disaster drill every half-year, wrapping the year boundary", () => {
    const items = drillItems([{ drillType: "disaster", drillDate: "2026-03-01", shift: "all" }], "2027-02-10");
    const disaster = items.filter((i) => i.key.startsWith("disaster"));
    expect(disaster.map((i) => [i.key, i.status])).toEqual([["disaster:2027H1", "ok"], ["disaster:2026H2", "overdue"]]);
  });
});

describe("staff credentials", () => {
  it("flags missing, expired and soon-to-expire DACS / TB", () => {
    expect(credentialStatus(undefined, "2026-12-17").status).toBe("overdue");
    expect(credentialStatus("2026-12-01", "2026-12-17").status).toBe("overdue");
    expect(credentialStatus("2027-01-10", "2026-12-17").status).toBe("due_soon");
    expect(credentialStatus("2027-06-01", "2026-12-17").status).toBe("ok");
    expect(credentialStatus("", "2026-12-17").status).toBe("ok");
  });

  it("checks annual training topics", () => {
    const items = staffItems([{ userId: "u1", name: "Ann", dacsExpiry: "", tbExpiry: "2027-06-01", trainingTopicsDone: 4, trainingTopicsTotal: 12 }], "2026-12-17");
    expect(items.find((i) => i.key === "training:u1")).toMatchObject({ status: "due_soon", detail: "4 of 12 topics done" });
    expect(items.find((i) => i.key === "dacs:u1")?.status).toBe("ok");
  });
});

describe("hour deadlines", () => {
  it("is overdue only after the deadline passes", () => {
    const now = Date.parse("2026-12-17T12:00:00Z");
    expect(hourDeadlineStatus("2026-12-17T11:59:00Z", now)).toBe("overdue");
    expect(hourDeadlineStatus("2026-12-18T11:00:00Z", now)).toBe("due_soon");
  });
});

describe("readiness score", () => {
  it("is 100 with nothing due", () => {
    expect(readinessScore([]).score).toBe(100);
  });

  it("weighs every area equally and gives partial credit for due soon", () => {
    const { score, areas } = readinessScore([it_("ok"), it_("overdue"), it_("due_soon", "drills")]);
    expect(areas.find((a) => a.area === "assessments")).toMatchObject({ score: 50, overdue: 1, tone: "critical" });
    expect(areas.find((a) => a.area === "drills")).toMatchObject({ score: 75, tone: "warning" });
    expect(areas.find((a) => a.area === "staff")).toMatchObject({ score: 100, total: 0, tone: "success" });
    expect(score).toBe(63); // (50 + 75) / 2, empty areas don't count
  });

  it("tones the overall score", () => {
    expect([scoreTone(95), scoreTone(80), scoreTone(60)]).toEqual(["success", "warning", "critical"]);
  });

  it("sorts worst and soonest first", () => {
    const sorted = sortItems([it_("ok", "drills", "2026-12-01"), it_("due_soon", "drills", "2026-12-19"), it_("overdue", "drills", "2026-12-30"), it_("due_soon", "drills", "2026-12-18")]);
    expect(sorted.map((i) => [i.status, i.dueDate])).toEqual([["overdue", "2026-12-30"], ["due_soon", "2026-12-18"], ["due_soon", "2026-12-19"], ["ok", "2026-12-01"]]);
  });
});
