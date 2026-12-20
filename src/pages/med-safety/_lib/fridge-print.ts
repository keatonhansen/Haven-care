import type { jsPDF } from "jspdf";
import { loadPdf } from "@/lib/pdf.ts";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { FRIDGE_MAX_F, FRIDGE_MIN_F } from "@/convex/medOversightLogic.ts";

/** Printable medication refrigerator temperature log for surveyors. */
export async function printFridgeLog(readings: Doc<"fridge_temps">[], locationName: string) {
  const { jsPDF: PDF, autoTable } = await loadPdf();
  const doc = new PDF({ unit: "mm", format: "letter" });
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("Medication Refrigerator Temperature Log", 14, 16);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(`${locationName}    Safe range ${FRIDGE_MIN_F}–${FRIDGE_MAX_F} °F    Printed ${new Date().toLocaleDateString()}`, 14, 23);
  autoTable(doc, {
    startY: 28,
    theme: "grid",
    styles: { fontSize: 8, cellPadding: 1.5, lineColor: 120, lineWidth: 0.15, textColor: 20 },
    headStyles: { fillColor: 235, textColor: 20, fontStyle: "bold" },
    head: [["Date / time", "Refrigerator", "Temp (°F)", "In range", "Action taken", "Initials / name"]],
    body: [...readings].sort((a, b) => a.readingAt.localeCompare(b.readingAt)).map((r) => [
      new Date(r.readingAt).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" }),
      r.fridgeName, String(r.tempF), r.inRange ? "Yes" : "NO", r.actionTaken ?? "", r.recordedByName,
    ]),
  });
  doc.save(`fridge-temperature-log-${locationName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "community"}.pdf`);
}
