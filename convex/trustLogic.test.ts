import { describe, expect, it } from "vitest";
import { available, balanceOf, needsWitness, parseCents, quarterRange, statement, withRunningBalance } from "./trustLogic.ts";

const t = (date: string, kind: "deposit" | "withdrawal", amountCents: number, status: "posted" | "pending" | "voided" = "posted", n = 0) =>
  ({ date, kind, amountCents, status, _creationTime: n });

describe("trust account rules", () => {
  it("parses dollar amounts to cents", () => {
    expect(parseCents("25")).toBe(2500);
    expect(parseCents("$12.5")).toBe(1250);
    expect(parseCents("0.07")).toBe(7);
    expect(parseCents("0")).toBeNull();
    expect(parseCents("1.234")).toBeNull();
    expect(parseCents("-5")).toBeNull();
    expect(parseCents("abc")).toBeNull();
  });

  it("only cash withdrawals need a co-signer", () => {
    expect(needsWitness("withdrawal", "cash")).toBe(true);
    expect(needsWitness("withdrawal", "check")).toBe(false);
    expect(needsWitness("deposit", "cash")).toBe(false);
  });

  it("counts only posted entries, and holds back pending withdrawals", () => {
    const txns = [t("2026-01-02", "deposit", 10000), t("2026-01-05", "withdrawal", 2500), t("2026-01-06", "withdrawal", 3000, "pending"), t("2026-01-07", "deposit", 999, "voided")];
    expect(balanceOf(txns)).toBe(7500);
    expect(available(7500, txns)).toBe(4500);
  });

  it("keeps a running balance in date order", () => {
    const rows = withRunningBalance([t("2026-02-01", "withdrawal", 500, "posted", 3), t("2026-01-01", "deposit", 2000, "posted", 1), t("2026-02-01", "withdrawal", 100, "pending", 4)]);
    expect(rows.map((r) => r.balanceAfter)).toEqual([2000, 1500, 1500]);
  });

  it("builds a quarterly statement", () => {
    expect(quarterRange(2026, 1)).toEqual({ start: "2026-01-01", end: "2026-03-31" });
    expect(quarterRange(2028, 1).end).toBe("2028-03-31");
    expect(quarterRange(2026, 4)).toEqual({ start: "2026-10-01", end: "2026-12-31" });
    const s = statement([t("2025-12-20", "deposit", 5000), t("2026-01-10", "withdrawal", 1200), t("2026-02-01", "deposit", 3000), t("2026-03-02", "withdrawal", 800, "voided"), t("2026-04-01", "deposit", 100)], "2026-01-01", "2026-03-31");
    expect(s).toMatchObject({ opening: 5000, deposits: 3000, withdrawals: 1200, closing: 6800 });
    expect(s.rows.map((r) => r.balanceAfter)).toEqual([3800, 6800]);
  });
});
