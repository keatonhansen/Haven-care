import Papa from "papaparse";
import {
  MAX_RECONCILE_ROWS, mapPharmacyRecord, missingColumns, normalizeHeader, type PharmacyRow,
} from "@/convex/pharmacyLinkLogic.ts";

export type ParsedMedList = { ok: true; rows: PharmacyRow[]; skipped: string[] } | { ok: false; message: string };

const MAX_BYTES = 5 * 1024 * 1024;

/** Read a pharmacy's active medication list (CSV) into rows, mapping columns by header name. */
export function parseMedList(file: File): Promise<ParsedMedList> {
  if (!/\.(csv|txt)$/i.test(file.name)) return Promise.resolve({ ok: false, message: "Upload a CSV file. Most pharmacy portals can save the med list as CSV." });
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
        const missing = missingColumns(results.meta.fields ?? []);
        if (missing.length > 0) {
          resolve({ ok: false, message: `The file needs a column for: ${missing.join(", ")}` });
          return;
        }
        const broken = new Map(results.errors.map((e) => [e.row, e.message]));
        const rows: PharmacyRow[] = [];
        const skipped: string[] = [];
        results.data.forEach((rec, i) => {
          const record = i + 1; // one-based data record, not a file line
          const err = broken.get(i);
          if (err) {
            skipped.push(`Record ${record}: ${err}`);
            return;
          }
          const row = mapPharmacyRecord(rec, record);
          if (row) rows.push(row);
          else skipped.push(`Record ${record}: no medication name`);
        });
        if (rows.length > MAX_RECONCILE_ROWS) {
          resolve({ ok: false, message: `The file has ${rows.length} medications; split it into files of ${MAX_RECONCILE_ROWS} or fewer` });
          return;
        }
        resolve({ ok: true, rows, skipped });
      },
      error: (e) => resolve({ ok: false, message: `The file couldn't be read: ${e.message}` }),
    });
  });
}
