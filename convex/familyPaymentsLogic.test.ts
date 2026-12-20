import { describe, expect, it } from "vitest";
import {
  CENT_VARIANT, DOLLAR_VARIANT, PENDING_DEADLINE_MS, lineItemsFor, nextCheckDelay, payBlocker, paymentOutcome, toCents,
} from "./familyPaymentsLogic";

describe("family payment rules", () => {
  it("builds the exact balance from dollar and cent line items", () => {
    expect(lineItemsFor(123456)).toEqual([
      { variant_id: DOLLAR_VARIANT, quantity: 1234 },
      { variant_id: CENT_VARIANT, quantity: 56 },
    ]);
    expect(lineItemsFor(500000)).toEqual([{ variant_id: DOLLAR_VARIANT, quantity: 5000 }]);
    expect(() => lineItemsFor(99)).toThrow();
    expect(() => lineItemsFor(100.5)).toThrow();
  });

  it("rounds dollar invoices to whole cents without float drift", () => {
    expect(toCents(4210.1)).toBe(421010);
    expect(toCents(0.29)).toBe(29);
  });

  it("only lets open statements in a sane range be paid", () => {
    expect(payBlocker({ status: "sent", totalAmount: 4200 })).toBeNull();
    expect(payBlocker({ status: "overdue", totalAmount: 1 })).toBeNull();
    expect(payBlocker({ status: "paid", totalAmount: 4200 })).toMatch(/already paid/);
    expect(payBlocker({ status: "draft", totalAmount: 4200 })).toMatch(/isn't ready/);
    expect(payBlocker({ status: "void", totalAmount: 4200 })).toMatch(/isn't ready/);
    expect(payBlocker({ status: "sent", totalAmount: 0.5 })).toMatch(/under \$1/);
    expect(payBlocker({ status: "sent", totalAmount: 60000 })).toMatch(/too large/);
  });

  it("reads checkout results, including delayed payments that never clear", () => {
    const t0 = 1_000_000;
    expect(paymentOutcome({ status: "complete", payment_status: "paid" }, t0, t0)).toBe("paid");
    expect(paymentOutcome({ status: "complete", payment_status: "no_payment_required" }, t0, t0)).toBe("paid");
    expect(paymentOutcome({ status: "complete", payment_status: "unpaid" }, t0, t0 + 1000)).toBe("pending");
    expect(paymentOutcome({ status: "open", payment_status: "unpaid" }, t0, t0)).toBe("pending");
    expect(paymentOutcome({ status: "expired", payment_status: "unpaid" }, t0, t0)).toBe("expired");
    expect(paymentOutcome({ status: "complete", payment_status: "unpaid" }, t0, t0 + PENDING_DEADLINE_MS + 1)).toBe("failed");
  });

  it("backs off between checks and eventually stops", () => {
    expect(nextCheckDelay(0, 0, 0)).toBe(10 * 60 * 1000);
    expect(nextCheckDelay(4, 0, 0)).toBe(12 * 60 * 60 * 1000);
    expect(nextCheckDelay(30, 0, PENDING_DEADLINE_MS + 1)).toBeNull();
  });
});
