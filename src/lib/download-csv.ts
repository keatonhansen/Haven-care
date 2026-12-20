import Papa from "papaparse";

/** Download rows as a CSV that opens cleanly in Excel (UTF-8 with a byte order mark). */
export function downloadCsv(fileName: string, rows: Record<string, string | number>[], columns: readonly string[]) {
  const csv = Papa.unparse({ fields: [...columns], data: rows.map((r) => columns.map((c) => r[c] ?? "")) });
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
