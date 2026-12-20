import { describe, expect, it } from "vitest";
import { parseQuantity, stockStatus, suggestedOrder } from "./supplyLogic.ts";

describe("stockStatus", () => {
  it("is out at zero, low below par, ok at or above par", () => {
    expect(stockStatus(0, 10)).toBe("out");
    expect(stockStatus(9, 10)).toBe("low");
    expect(stockStatus(10, 10)).toBe("ok");
    expect(stockStatus(0, 0)).toBe("out");
  });
});

describe("suggestedOrder", () => {
  it("orders back up to par", () => {
    expect(suggestedOrder(3, 10)).toBe(7);
    expect(suggestedOrder(12, 10)).toBe(0);
  });

  it("rounds up to whole packs", () => {
    expect(suggestedOrder(3, 10, 4)).toBe(8);
    expect(suggestedOrder(6, 10, 4)).toBe(4);
    expect(suggestedOrder(10, 10, 4)).toBe(0);
  });

  it("treats negative stock as zero", () => {
    expect(suggestedOrder(-2, 5)).toBe(5);
  });
});

describe("parseQuantity", () => {
  it("accepts whole numbers only", () => {
    expect(parseQuantity(" 12 ")).toBe(12);
    expect(parseQuantity("0")).toBe(0);
    expect(parseQuantity("")).toBeNull();
    expect(parseQuantity("-3")).toBeNull();
    expect(parseQuantity("2.5")).toBeNull();
    expect(parseQuantity("abc")).toBeNull();
  });
});
