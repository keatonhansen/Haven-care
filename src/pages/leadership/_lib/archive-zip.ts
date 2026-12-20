import JSZip from "jszip";
import { safeName } from "@/convex/recordsRetentionLogic.ts";

export type ExportBundle = {
  name: string; endDate: string | null; keepUntil: string | null; exportedAt: string; exportedBy: string;
  files: { folder: string; name: string; url: string }[];
  record: Record<string, unknown>;
};

/** Builds and downloads a ZIP with the record as JSON, a readable summary, and every attached file. */
export async function downloadArchive(bundle: ExportBundle, kind: "staff" | "resident"): Promise<{ missing: number }> {
  const zip = new JSZip();
  const root = zip.folder(safeName(bundle.name))!;
  const summary = [
    `${kind === "staff" ? "Personnel file" : "Resident record"}: ${bundle.name}`,
    `${kind === "staff" ? "Last day worked" : "Discharged"}: ${bundle.endDate ?? "not recorded"}`,
    `Keep until: ${bundle.keepUntil ?? "unknown (no end date recorded)"} (4 years, Utah R432-270-20)`,
    `Exported ${new Date(bundle.exportedAt).toLocaleString()} by ${bundle.exportedBy}`,
    "",
    "Contents:",
    ...Object.entries(bundle.record).map(([k, v]) => `- ${k}: ${Array.isArray(v) ? `${v.length} entr${v.length === 1 ? "y" : "ies"}` : "1"}`),
    `- attached files: ${bundle.files.length}`,
  ].join("\n");
  root.file("README.txt", summary);
  root.file("record.json", JSON.stringify(bundle.record, null, 2));

  let missing = 0;
  const used = new Set<string>();
  for (const f of bundle.files) {
    try {
      const res = await fetch(f.url);
      if (!res.ok) throw new Error(String(res.status));
      // Two documents can share a name; keep both
      let path = `${f.folder}/${f.name}`;
      for (let n = 2; used.has(path); n++) path = `${f.folder}/${n}-${f.name}`;
      used.add(path);
      root.file(path, await res.blob());
    } catch {
      missing++;
    }
  }
  const blob = await zip.generateAsync({ type: "blob" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${safeName(bundle.name)} record ${bundle.exportedAt.slice(0, 10)}.zip`;
  a.click();
  URL.revokeObjectURL(a.href);
  return { missing };
}
