import { describe, expect, it } from "vitest";
import type { Id } from "./_generated/dataModel";
import { classifyAuditLog, groupChanges, inWindow, toneFor, type ChangeItem } from "./handoffChangesLogic";
import { daysOverdue, residentNoteProblem } from "./handoffLogic";

// Day shift on 2026-10-26 at UTC offset 0: 06:00 to 14:00 UTC
const W = { startMs: Date.parse("2026-10-26T06:00:00Z"), endMs: Date.parse("2026-10-26T14:00:00Z") };

describe("change detection window", () => {
  it("includes the first moment of the shift and excludes the first moment of the next", () => {
    expect(inWindow("2026-10-26T06:00:00.000Z", W)).toBe(true);
    expect(inWindow("2026-10-26T13:59:59.999Z", W)).toBe(true);
    expect(inWindow("2026-10-26T14:00:00.000Z", W)).toBe(false);
    expect(inWindow("2026-10-26T05:59:59.999Z", W)).toBe(false);
    expect(inWindow(W.startMs, W)).toBe(true);
  });

  it("treats missing or unreadable times as outside the shift", () => {
    expect(inWindow(null, W)).toBe(false);
    expect(inWindow(undefined, W)).toBe(false);
    expect(inWindow("", W)).toBe(false);
    expect(inWindow("not a date", W)).toBe(false);
  });
});

describe("classifyAuditLog", () => {
  it("reports code status only when it actually changed", () => {
    const changed = { action: "update", resourceType: "code_status", description: "Changed Jane's code status to DNR", before: '{"status":"full_code"}', after: '{"status":"dnr"}' };
    const confirmed = { ...changed, description: "Confirmed", before: '{"status":"dnr"}', after: '{"status":"dnr"}' };
    expect(classifyAuditLog(changed)).toEqual([{ kind: "code_status", text: "Changed Jane's code status to DNR" }]);
    expect(classifyAuditLog(confirmed)).toEqual([]);
  });

  it("picks code status, allergy and room edits out of a profile update and ignores the rest", () => {
    const log = {
      action: "lead.update", resourceType: "lead", description: "Updated resident profile",
      before: JSON.stringify({ allergies: "NKDA", unitNumber: "12", phone: "1", advanceDirective: "full_code" }),
      after: JSON.stringify({ allergies: "Penicillin", unitNumber: "14", phone: "2", advanceDirective: "dnr_dni" }),
    };
    expect(classifyAuditLog(log).map((c) => c.kind)).toEqual(["code_status", "allergy", "room"]);
    expect(classifyAuditLog({ ...log, after: JSON.stringify({ phone: "3" }) })).toEqual([]);
    // Same value re-saved is not a change
    expect(classifyAuditLog({ ...log, after: JSON.stringify({ allergies: " NKDA " }) })).toEqual([]);
  });

  it("maps admissions, discharges, transfers, med changes and orders", () => {
    expect(classifyAuditLog({ action: "lead.stage_change", resourceType: "lead", description: 'Stage changed to "moved_in"' })[0].kind).toBe("admission");
    expect(classifyAuditLog({ action: "lead.stage_change", resourceType: "lead", description: 'Stage changed to "moved_out"' })[0].kind).toBe("discharge");
    expect(classifyAuditLog({ action: "lead.stage_change", resourceType: "lead", description: 'Stage changed to "tour"' })).toEqual([]);
    expect(classifyAuditLog({ action: "create", resourceType: "resident_leave", description: "Marked Jane out: Hospital admission" })[0].kind).toBe("transfer");
    expect(classifyAuditLog({ action: "update", resourceType: "resident_leave", description: "Jane returned from er visit" })[0].kind).toBe("transfer");
    expect(classifyAuditLog({ action: "update", resourceType: "resident_leave", description: "Updated return checklist for Jane" })).toEqual([]);
    expect(classifyAuditLog({ action: "medication.discontinue", resourceType: "medication", description: "Changed isActive" })[0].kind).toBe("med_change");
    // New meds are read from the eMAR itself, so the audit entry would be a duplicate
    expect(classifyAuditLog({ action: "medication.create", resourceType: "medication", description: "Added" })).toEqual([]);
    expect(classifyAuditLog({ action: "mar.correction", resourceType: "medication", description: "Fixed" })).toEqual([]);
    expect(classifyAuditLog({ action: "create", resourceType: "lab_order", description: "Ordered CBC" })[0]).toMatchObject({ kind: "order", tab: "medical" });
  });

  it("survives malformed before/after JSON", () => {
    expect(classifyAuditLog({ action: "lead.update", resourceType: "lead", description: "x", before: "{oops", after: "[1]" })).toEqual([]);
  });
});

describe("groupChanges", () => {
  const lead = (n: number) => `lead${n}` as Id<"leads">;
  const change = (over: Partial<ChangeItem>): ChangeItem => ({
    key: Math.random().toString(), leadId: lead(1), residentName: "Ann", unitNumber: "1", kind: "note",
    text: "x", at: "2026-10-26T08:00:00.000Z", by: null, tone: "info", tab: "notes", ...over,
  });

  it("returns no groups when nothing changed", () => {
    expect(groupChanges([])).toEqual([]);
  });

  it("puts the resident with the most serious change first and drops duplicate text", () => {
    const groups = groupChanges([
      change({ leadId: lead(1), residentName: "Ann", text: "Daughter called" }),
      change({ leadId: lead(1), residentName: "Ann", text: "daughter called " }),
      change({ leadId: lead(2), residentName: "Bob", kind: "fall", tone: toneFor("fall", "high"), text: "Fall in bathroom" }),
    ]);
    expect(groups.map((g) => g.residentName)).toEqual(["Bob", "Ann"]);
    expect(groups[0].tone).toBe("critical");
    expect(groups[1].items).toHaveLength(1);
  });

  it("keeps red for serious incidents only", () => {
    expect(toneFor("fall", "low")).toBe("warning");
    expect(toneFor("incident", "critical")).toBe("critical");
    expect(toneFor("code_status")).toBe("warning");
    expect(toneFor("note")).toBe("info");
  });
});

describe("handoff note and overdue rules", () => {
  it("requires a short non-blank note", () => {
    expect(residentNoteProblem("   ")).toMatch(/Write/);
    expect(residentNoteProblem("x".repeat(281))).toMatch(/under 280/);
    expect(residentNoteProblem(" Family visiting at 3 ")).toBeNull();
  });

  it("counts whole days overdue", () => {
    expect(daysOverdue("2026-10-20", "2026-10-26")).toBe(6);
    expect(daysOverdue("2026-10-26", "2026-10-26")).toBe(0);
    expect(daysOverdue("2026-11-01", "2026-10-26")).toBe(0);
  });
});
