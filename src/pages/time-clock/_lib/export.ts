import type { TimesheetRow } from "@/convex/timeClock.ts";
import { breakMinutes, decimalHours } from "@/convex/timeClockLogic.ts";
import { exportSectionCSV, exportSectionsPDF, type ReportSection } from "@/lib/survey-export.ts";
import { exceptionLabel, timeOf } from "./format.ts";
import { runPdf } from "@/lib/pdf.ts";

const ROLE_LABEL = (r: string | null) => (r ? r.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : "");

function summarySection(rows: TimesheetRow[], locationName: string, period: { start: string; end: string }): ReportSection {
  return {
    title: `Payroll summary ${locationName} ${period.start}`,
    summary: [locationName, `Pay period ${period.start} to ${period.end}`, `${rows.length} staff`],
    head: ["Employee", "Role", "Week 1 hours", "Week 2 hours", "Regular hours", "Overtime hours", "NOC differential hours", "Total hours", "Approved", "Approved by", "Exceptions"],
    body: rows.map((r) => [
      r.name, ROLE_LABEL(r.role),
      decimalHours(r.totals.weeks[0]?.minutes ?? 0), decimalHours(r.totals.weeks[1]?.minutes ?? 0),
      decimalHours(r.totals.regular), decimalHours(r.totals.overtime), decimalHours(r.totals.noc), decimalHours(r.totals.total),
      r.approval ? "Yes" : "No", r.approval?.approvedByName ?? "",
      r.exceptions.map(exceptionLabel).join("; "),
    ]),
    emptyText: "No time recorded",
  };
}

/** One row per summary line, for importing into a payroll system. */
export function exportPayrollCSV(rows: TimesheetRow[], locationName: string, period: { start: string; end: string }) {
  exportSectionCSV(summarySection(rows, locationName, period));
}

/** Every punch, for audits and disputes. */
export function exportPunchDetailCSV(rows: TimesheetRow[], locationName: string, period: { start: string; end: string }) {
  const now = Date.now();
  exportSectionCSV({
    title: `Time punches ${locationName} ${period.start}`,
    summary: [],
    head: ["Employee", "Work date", "Clock in", "Clock out", "Break minutes", "Hours", "NOC hours", "Scheduled start", "Late minutes", "Edited", "Edit reason"],
    body: rows.flatMap((r) => r.punches.map((p) => [
      r.name, p.workDate,
      new Date(p.clockInAt).toLocaleString(), p.clockOutAt ? new Date(p.clockOutAt).toLocaleString() : "Open",
      String(breakMinutes(p, now)), decimalHours(p.minutes), decimalHours(p.nocMinutes),
      p.scheduledStartAt ? timeOf(p.scheduledStartAt) : "", String(p.lateMinutes),
      p.editedAt ? "Yes" : "No", p.editReason ?? "",
    ])),
    emptyText: "",
  });
}

export function exportPayrollPDF(rows: TimesheetRow[], locationName: string, period: { start: string; end: string }, preparedBy: string) {
  const s = summarySection(rows, locationName, period);
  runPdf(() => exportSectionsPDF("Payroll summary", `${locationName} · ${period.start} to ${period.end}`, [{ ...s, title: "Hours by employee" }], preparedBy, { kicker: "Payroll" }));
}
