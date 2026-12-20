import { describe, expect, it } from "vitest";
import {
  MAX_PIN_ATTEMPTS, auditCsvRows, dayRangeMs, grantExpiry, hashPin, isGrantActive, maskedValue, normalizeSsn,
  pinCheckResult, pinProblem, primaryDiagnosis, reasonProblem,
} from "./securityLogic";

describe("station PIN rules", () => {
  it("accepts only 4 digits that aren't easy to guess", () => {
    expect(pinProblem("4829")).toBeNull();
    expect(pinProblem("482")).toMatch(/4 digits/);
    expect(pinProblem("48a9")).toMatch(/4 digits/);
    expect(pinProblem("1234")).toMatch(/harder/);
    expect(pinProblem("0000")).toMatch(/harder/);
  });

  it("counts down wrong tries and then locks for good", () => {
    expect(pinCheckResult(true, 0)).toEqual({ ok: true });
    expect(pinCheckResult(false, 0)).toEqual({ ok: false, attemptsLeft: MAX_PIN_ATTEMPTS - 1, lockedOut: false });
    expect(pinCheckResult(false, MAX_PIN_ATTEMPTS - 1)).toEqual({ ok: false, attemptsLeft: 0, lockedOut: true });
    // Once locked, even the right PIN doesn't open it
    expect(pinCheckResult(true, MAX_PIN_ATTEMPTS)).toEqual({ ok: false, attemptsLeft: 0, lockedOut: true });
  });

  it("hashes with the salt so two people's same PIN don't match", async () => {
    const a = await hashPin("4829", "salt-a");
    expect(a).toBe(await hashPin("4829", "salt-a"));
    expect(a).not.toBe(await hashPin("4829", "salt-b"));
    expect(a).not.toContain("4829");
  });
});

describe("masked identifiers", () => {
  it("normalises valid SSNs and rejects numbers never issued", () => {
    expect(normalizeSsn("123456789")).toBe("123-45-6789");
    expect(normalizeSsn("123-45-6789")).toBe("123-45-6789");
    expect(normalizeSsn("000-12-3456")).toBeNull();
    expect(normalizeSsn("666-12-3456")).toBeNull();
    expect(normalizeSsn("912-12-3456")).toBeNull();
    expect(normalizeSsn("123-00-4567")).toBeNull();
    expect(normalizeSsn("12345")).toBeNull();
  });

  it("shows only the birth year until revealed", () => {
    expect(maskedValue("dob", "1942-03-15")).toBe("••/••/1942");
    expect(maskedValue("ssn", "123-45-6789")).toBe("•••-••-••••");
    expect(maskedValue("diagnosis", "Dementia")).toBe("Hidden");
    expect(maskedValue("dob", undefined)).toBeNull();
  });

  it("takes the first listed diagnosis as primary", () => {
    expect(primaryDiagnosis("Dementia, CHF; Diabetes")).toBe("Dementia");
    expect(primaryDiagnosis("\n  CHF\nCOPD")).toBe("CHF");
    expect(primaryDiagnosis("   ")).toBeNull();
  });
});

describe("break-glass rules", () => {
  it("needs a real reason", () => {
    expect(reasonProblem("fell")).toMatch(/at least/);
    expect(reasonProblem("          ")).toMatch(/at least/);
    expect(reasonProblem("Resident fell, need code status")).toBeNull();
    // Spec: at least 15 characters
    expect(reasonProblem("x".repeat(14))).toMatch(/at least 15/);
    expect(reasonProblem("x".repeat(15))).toBeNull();
    expect(reasonProblem("x".repeat(501))).toMatch(/under/);
  });

  it("expires after an hour", () => {
    const now = Date.parse("2026-12-17T10:00:00Z");
    const until = grantExpiry(now);
    expect(until).toBe("2026-12-17T11:00:00.000Z");
    expect(isGrantActive(until, "2026-12-17T10:59:59.000Z")).toBe(true);
    expect(isGrantActive(until, "2026-12-17T11:00:00.000Z")).toBe(false);
  });
});

describe("audit export", () => {
  it("neutralises cells a spreadsheet would run as formulas", () => {
    const [row] = auditCsvRows([{
      _creationTime: Date.parse("2026-12-17T10:00:00Z"), userName: "=HYPERLINK(\"x\")", action: "PHI_VIEW",
      resourceType: "lead", description: "+cmd", leadId: "abc",
    }]);
    expect(row["Time (UTC)"]).toBe("2026-12-17T10:00:00.000Z");
    expect(row.User).toBe("'=HYPERLINK(\"x\")");
    expect(row.Description).toBe("'+cmd");
    expect(row.Action).toBe("PHI_VIEW");
  });

  it("turns local days into an inclusive time range", () => {
    // UTC-6 (getTimezoneOffset 360): local midnight is 06:00 UTC
    const r = dayRangeMs("2026-12-01", "2026-12-02", 360);
    expect(new Date(r.startMs!).toISOString()).toBe("2026-12-01T06:00:00.000Z");
    expect(new Date(r.endMs!).toISOString()).toBe("2026-12-03T05:59:59.999Z");
    expect(dayRangeMs("", "bad", 0)).toEqual({ startMs: undefined, endMs: undefined });
  });
});
