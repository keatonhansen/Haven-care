import { describe, expect, it } from "vitest";
import { DEFAULT_RATE_CARD, chargesForPeriod, isDay, isValidQuantity, lineAmountCents, parsePriceCents, rateLabel, sumCents, sumRates } from "./chargeLogic.ts";

describe("parsePriceCents", () => {
  it("reads common money formats", () => {
    expect(parsePriceCents("12")).toBe(1200);
    expect(parsePriceCents("$12.5")).toBe(1250);
    expect(parsePriceCents("1,200.05")).toBe(120005);
    expect(parsePriceCents("0")).toBe(0);
  });
  it("rejects negatives, extra decimals and huge amounts", () => {
    expect(parsePriceCents("-5")).toBeUndefined();
    expect(parsePriceCents("1.234")).toBeUndefined();
    expect(parsePriceCents("abc")).toBeUndefined();
    expect(parsePriceCents("20000")).toBeUndefined();
  });
});

describe("amounts", () => {
  it("multiplies without float drift", () => {
    expect(lineAmountCents(3, 1999)).toBe(5997);
    expect(lineAmountCents(12.5, 150)).toBe(1875); // 12.5 miles at $1.50
    expect(sumCents([{ amountCents: 1 }, { amountCents: 2 }])).toBe(3);
  });
  it("allows fractional quantities up to two decimals", () => {
    expect(isValidQuantity(1)).toBe(true);
    expect(isValidQuantity(0.25)).toBe(true);
    expect(isValidQuantity(0)).toBe(false);
    expect(isValidQuantity(1.005)).toBe(false);
    expect(isValidQuantity(5000)).toBe(false);
  });
});

describe("chargesForPeriod", () => {
  it("picks unbilled charges dated on or before the period end", () => {
    const rows = [
      { id: 1, serviceDate: "2026-09-28", status: "unbilled" },
      { id: 2, serviceDate: "2026-10-31", status: "unbilled" },
      { id: 3, serviceDate: "2026-11-01", status: "unbilled" },
      { id: 4, serviceDate: "2026-10-05", status: "void" },
    ];
    expect(chargesForPeriod(rows, "2026-10-31").map((r) => r.id)).toEqual([1, 2]);
  });
});

describe("rate card", () => {
  it("formats ranges and starting-at prices", () => {
    expect(rateLabel({ minCents: 410000, maxCents: 440000 })).toBe("$4,100 – $4,400");
    expect(rateLabel({ minCents: 650000, isStartingAt: true })).toBe("from $6,500");
    expect(rateLabel({ minCents: 4000 })).toBe("$40");
  });
  it("sums picked rows and ignores unknown or empty picks", () => {
    const rows = DEFAULT_RATE_CARD;
    expect(sumRates(rows, ["Care level two", "Med management level one", undefined, "Nope"])).toBe(135000 + 45000);
  });
  it("uses the 2026 Ranges sheet for laundry and phone", () => {
    const get = (n: string) => DEFAULT_RATE_CARD.find((r) => r.name === n)?.minCents;
    expect(get("Personal laundry")).toBe(20000);
    expect(get("Telephone")).toBe(4000);
  });
});

describe("isDay", () => {
  it("accepts real calendar days only", () => {
    expect(isDay("2026-10-25")).toBe(true);
    expect(isDay("2026-02-30")).toBe(false);
    expect(isDay("10/25/2026")).toBe(false);
  });
});
