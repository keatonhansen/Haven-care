import { describe, expect, it } from "vitest";
import { partitionCards } from "./card-layout.ts";

describe("partitionCards", () => {
  it("moves zero-count cards to the compact strip and keeps the role's order", () => {
    const { full, quiet } = partitionCards(
      ["occupancy", "leads", "workOrders", "tasks", "incidents", "meds"],
      { leads: 1, workOrders: 0, tasks: 0, incidents: 3 },
    );
    expect(full).toEqual(["occupancy", "leads", "incidents", "meds"]);
    expect(quiet).toEqual(["workOrders", "tasks"]);
  });

  it("never collapses occupancy or med pass, even at zero", () => {
    const { full, quiet } = partitionCards(["occupancy", "meds"], { occupancy: 0, meds: 0 });
    expect(full).toEqual(["occupancy", "meds"]);
    expect(quiet).toEqual([]);
  });

  it("treats a missing count as zero", () => {
    expect(partitionCards(["signatures"], {}).quiet).toEqual(["signatures"]);
  });
});
