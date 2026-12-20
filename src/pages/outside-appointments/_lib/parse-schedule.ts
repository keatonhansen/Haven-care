import Papa from "papaparse";
import type { Infer } from "convex/values";
import {
  MAX_IMPORT_ROWS, mapScheduleRecord, mapVisitType, missingScheduleColumns, normalizeHeader, parseDateParts, parseMinutes, parseTimeParts,
} from "@/convex/providerLinkLogic.ts";
import type { outsideVisitTypeValidator } from "@/convex/outsideVisitLogic.ts";

export type ScheduleRow = {
  record: number;
  patientId: string;
  name: string;
  startTime?: string;
  endTime?: string;
  problem?: string;
  providerName: string;
  type: Infer<typeof outsideVisitTypeValidator>;
  reason: string;
  location: string;
};

export type ParsedSchedule = { ok: true; rows: ScheduleRow[]; skipped: string[] } | { ok: false; message: string };

const MAX_BYTES = 5 * 1024 * 1024;

/** Date and time from the file are in this community's local time, so build the instant in the browser. */
function toTimes(date: string, time: string, minutes: string): Pick<ScheduleRow, "startTime" | "endTime" | "problem"> {
  const d = parseDateParts(date);
  if (!d) return { problem: `Can't read the date "${date}"` };
  const t = time ? parseTimeParts(time) : null;
  if (!t) return { problem: time ? `Can't read the time "${time}"` : "No appointment time" };
  const start = new Date(d.year, d.month - 1, d.day, t.hour, t.minute);
  const end = new Date(start.getTime() + parseMinutes(minutes) * 60_000);
  return { startTime: start.toISOString(), endTime: end.toISOString() };
}

/** Read a provider's appointment schedule (CSV) into rows, mapping columns by header name. */
export function parseSchedule(file: File): Promise<ParsedSchedule> {
  if (!/\.(csv|txt)$/i.test(file.name)) return Promise.resolve({ ok: false, message: "Upload a CSV file. Most provider systems can save a schedule as CSV." });
  if (file.size > MAX_BYTES) return Promise.resolve({ ok: false, message: "That file is over 5 MB" });
  return new Promise((resolve) => {
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: "greedy",
      dynamicTyping: false,
      transformHeader: normalizeHeader,
      complete: (results) => {
        const fileErrors = results.errors.filter((e) => e.type !== "FieldMismatch" || typeof e.row !== "number");
        if (fileErrors.length > 0) {
          resolve({ ok: false, message: `The file couldn't be read: ${fileErrors[0].message}` });
          return;
        }
        const missing = missingScheduleColumns(results.meta.fields ?? []);
        if (missing.length > 0) {
          resolve({ ok: false, message: `The file needs a column for: ${missing.join(", ")}` });
          return;
        }
        const broken = new Map(results.errors.map((e) => [e.row, e.message]));
        const rows: ScheduleRow[] = [];
        const skipped: string[] = [];
        results.data.forEach((rec, i) => {
          const record = i + 1; // one-based data record, not a file line
          const err = broken.get(i);
          if (err) {
            skipped.push(`Record ${record}: ${err}`);
            return;
          }
          const r = mapScheduleRecord(rec, record);
          if (!r.name && !r.patientId) {
            skipped.push(`Record ${record}: no patient`);
            return;
          }
          rows.push({
            record, patientId: r.patientId, name: r.name, providerName: r.providerName, reason: r.reason, location: r.location,
            type: mapVisitType(r.type), ...toTimes(r.date, r.time, r.minutes),
          });
        });
        if (rows.length > MAX_IMPORT_ROWS) {
          resolve({ ok: false, message: `The file has ${rows.length} appointments; split it into files of ${MAX_IMPORT_ROWS} or fewer` });
          return;
        }
        resolve({ ok: true, rows, skipped });
      },
      error: (e) => resolve({ ok: false, message: `The file couldn't be read: ${e.message}` }),
    });
  });
}
