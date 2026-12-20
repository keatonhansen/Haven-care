import type { jsPDF } from "jspdf";
import { loadPdf } from "@/lib/pdf.ts";
import type { TrainingEntry } from "@/convex/training.ts";
import type { TrainingKind } from "@/convex/trainingLogic.ts";
import { dateLabel } from "./status.ts";

const FORM_TITLE: Record<"orientation" | "inservice" | "competency", string> = {
  orientation: "ORIENTATION TRAINING RECORD",
  inservice: "INSERVICE TRAINING RECORD",
  competency: "COMPETENCY TRAINING RECORD",
};

// One-on-one hours are part of new-hire orientation; administrator education goes on the in-service sheet
const formFor = (k: TrainingKind): keyof typeof FORM_TITLE => (k === "one_on_one" ? "orientation" : k === "admin_ce" ? "inservice" : k);

const signed = (name: string | null, at: string | null) => (name && at ? `${name}\n${new Date(at).toLocaleDateString()}` : "");

/** Fills the Utah DHHS training record layout: one page per record type that has entries. */
export async function printTrainingRecords(staff: { name: string; discipline: string; hireDate: string | null }, entries: TrainingEntry[]) {
  const { jsPDF: PDF, autoTable } = await loadPdf();
  const doc = new PDF({ orientation: "landscape", unit: "mm", format: "letter" });
  const pageW = doc.internal.pageSize.getWidth();
  const kinds = (["orientation", "inservice", "competency"] as const).filter((k) => entries.some((e) => formFor(e.kind) === k));
  const pages = kinds.length > 0 ? kinds : (["inservice"] as const);

  pages.forEach((kind, i) => {
    if (i > 0) doc.addPage();
    doc.setFont("times", "bold");
    doc.setFontSize(13);
    doc.text(FORM_TITLE[kind], 18, 22);
    doc.setFontSize(10);
    doc.text(`Name  ${staff.name}`, 18, 32);
    doc.text(`Discipline  ${staff.discipline}`, pageW / 2 - 10, 32);
    doc.text(`Date of Hire  ${dateLabel(staff.hireDate)}`, pageW - 75, 32);
    const rows = entries
      .filter((e) => formFor(e.kind) === kind)
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((e) => [
        dateLabel(e.date),
        `${e.title}${e.hours ? ` (${e.hours} hr${e.hours === 1 ? "" : "s"})` : ""}${e.trainerName ? `, by ${e.trainerName}` : ""}`,
        e.legacy ? "On file" : signed(e.employeeSignature, e.employeeSignedAt),
        e.legacy ? "On file" : signed(e.supervisorName, e.supervisorSignedAt),
      ]);
    // Pad to the blank lines on the paper form so staff can hand-write more
    while (rows.length < 22) rows.push(["", "", "", ""]);
    autoTable(doc, {
      startY: 38,
      head: [["DATE", "SPECIFIC TRAINING ACTIVITY", "EMPLOYEE\nSIGNATURE", "SUPERVISOR\nOR DESIGNEE\nSIGNATURE"]],
      body: rows,
      theme: "grid",
      styles: { font: "times", fontSize: 8.5, cellPadding: 1.4, lineColor: 0, lineWidth: 0.2, textColor: 0, minCellHeight: 6 },
      headStyles: { fillColor: 255, textColor: 0, fontStyle: "bold", halign: "center", valign: "middle" },
      columnStyles: { 0: { cellWidth: 26 }, 2: { cellWidth: 36 }, 3: { cellWidth: 40 } },
      margin: { left: 18, right: 18 },
    });
  });
  doc.save(`training-record-${staff.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.pdf`);
}
