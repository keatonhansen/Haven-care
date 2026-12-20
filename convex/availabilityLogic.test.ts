import { describe, expect, it } from "vitest";
import { byPriority, daysBetween, holdExpired, matches, matchingEntries, swapTarget } from "./availabilityLogic";

const e = (o: Partial<{ _id: string; rank: number; addedOn: string; status: "active" | "offered"; roomTypes: string[]; wings: string[] }>) => ({
  _id: "x", rank: 1, addedOn: "2026-01-01", status: "active" as const, roomTypes: [], wings: [], ...o,
});

describe("availability rules", () => {
  it("treats empty preferences as any", () => {
    expect(matches({ roomType: "studio", wing: "MC" }, e({}))).toBe(true);
    expect(matches({ roomType: "studio" }, e({ wings: ["MC"] }))).toBe(false);
    expect(matches({ roomType: "studio", wing: "MC" }, e({ roomTypes: ["private"] }))).toBe(false);
    expect(matches({ roomType: "private", wing: "MC" }, e({ roomTypes: ["private", "studio"], wings: ["MC"] }))).toBe(true);
  });

  it("orders by rank then date, and only offers to active entries", () => {
    const list = [e({ _id: "b", rank: 2 }), e({ _id: "c", rank: 1, addedOn: "2026-02-01" }), e({ _id: "a", rank: 1 }), e({ _id: "o", rank: 0, status: "offered" })];
    expect([...list].sort(byPriority).map((x) => x._id)).toEqual(["o", "a", "c", "b"]);
    expect(matchingEntries({ roomType: "private" }, list).map((x) => x._id)).toEqual(["a", "c", "b"]);
  });

  it("swaps with the neighbor and stops at the ends", () => {
    const list = [e({ _id: "a", rank: 1 }), e({ _id: "b", rank: 2 })];
    expect(swapTarget(list, "b", "up")?.map((x) => x._id)).toEqual(["b", "a"]);
    expect(swapTarget(list, "a", "up")).toBeNull();
    expect(swapTarget(list, "b", "down")).toBeNull();
  });

  it("counts days and expires holds after their end date", () => {
    expect(daysBetween("2026-03-07", "2026-03-10")).toBe(3);
    expect(daysBetween("2026-02-28", "2026-03-01")).toBe(1);
    expect(holdExpired("2026-03-10", "2026-03-10")).toBe(false);
    expect(holdExpired("2026-03-09", "2026-03-10")).toBe(true);
    expect(holdExpired(undefined, "2026-03-10")).toBe(false);
  });
});
