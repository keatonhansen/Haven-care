import { describe, expect, it } from "vitest";
import {
  MAX_PROMPT_ORDERS, buildSupervisorPrompt, friendlySupervisorError, shouldStartDailyReview, supervisorCappedNote,
  type SupervisorWorkOrder,
} from "./maintenanceSupervisorLogic";

const order: SupervisorWorkOrder = {
  description: "Leak under\nsink", type: "Plumbing", priority: "urgent", status: "in_progress",
  where: "Apt 12", dueDate: "2026-12-20", openedOn: "2026-12-18",
};

describe("shouldStartDailyReview", () => {
  it("starts only when on and idle", () => {
    expect(shouldStartDailyReview({ enabled: true, runInProgress: false })).toBe(true);
    expect(shouldStartDailyReview({ enabled: true, runInProgress: true })).toBe(false);
    expect(shouldStartDailyReview({ enabled: false, runInProgress: false })).toBe(false);
  });
});

describe("buildSupervisorPrompt", () => {
  it("includes the date, community, orders and tasks on single lines", () => {
    const prompt = buildSupervisorPrompt({
      communityName: "St. George", today: "2026-12-19", workOrders: [order],
      tasks: [{ name: "Generator test", group: "Emergency", status: "Overdue by 3 days" }],
    });
    expect(prompt).toContain("Today is 2026-12-19");
    expect(prompt).toContain("St. George");
    expect(prompt).toContain("- [urgent] Plumbing · in progress · Apt 12 · opened 2026-12-18 · due 2026-12-20: Leak under sink");
    expect(prompt).toContain("- Generator test (Emergency): Overdue by 3 days");
  });

  it("says None when empty and caps long lists", () => {
    const empty = buildSupervisorPrompt({ communityName: "A", today: "2026-12-19", workOrders: [], tasks: [] });
    expect(empty).toContain("## Open work orders (0)\n- None");
    const many = Array.from({ length: MAX_PROMPT_ORDERS + 5 }, () => order);
    const capped = buildSupervisorPrompt({ communityName: "A", today: "2026-12-19", workOrders: many, tasks: [] });
    expect(capped).toContain("…and 5 more not listed");
  });
});

describe("friendlySupervisorError", () => {
  it("never shows a raw code and falls back for unknown codes", () => {
    expect(friendlySupervisorError("out_of_credits")).toMatch(/credits/);
    expect(friendlySupervisorError("agent_unavailable")).toBe("The Maintenance Supervisor is not available right now.");
    expect(friendlySupervisorError("sign_in_required")).toMatch(/Sign in/);
    expect(friendlySupervisorError("something_new")).toBe("The maintenance review didn't finish. Run it again.");
    expect(friendlySupervisorError(null)).toBe("The maintenance review didn't finish. Run it again.");
  });
});

describe("supervisorCappedNote", () => {
  it("explains a length cap separately", () => {
    expect(supervisorCappedNote("output")).toMatch(/length/);
    expect(supervisorCappedNote("time")).toMatch(/stopped early/);
  });
});
