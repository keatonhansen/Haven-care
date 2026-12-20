import type { jsPDF } from "jspdf";
import { loadPdf } from "@/lib/pdf.ts";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { CYCLE_WEEKS, MENU_RULE } from "@/convex/diningLogic.ts";

type MenuItem = { name: string; type: "entree" | "side" | "dessert" };
type CycleDay = { day: number; meals: Record<"Breakfast" | "Lunch" | "Dinner", MenuItem[]> };
const DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const list = (items: MenuItem[]) => items.map((i) => i.name).join("\n");

/** One page per week with a dietitian signature line, for the certified dietitian to approve. */
export async function printCycleMenu(days: CycleDay[], approval: Doc<"menu_approvals"> | null) {
  const { jsPDF: PDF, autoTable } = await loadPdf();
  const doc = new PDF({ unit: "mm", format: "letter", orientation: "landscape" });
  for (let w = 0; w < CYCLE_WEEKS; w++) {
    if (w > 0) doc.addPage();
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text(`The Abbington · ${CYCLE_WEEKS}-Week Cycle Menu · Week ${w + 1}`, 14, 14);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.text(`Utah ${MENU_RULE}: menus planned at least ${CYCLE_WEEKS} weeks in advance and approved by a certified dietitian.`, 14, 19);
    autoTable(doc, {
      startY: 23,
      theme: "grid",
      styles: { fontSize: 7, cellPadding: 1.2, lineColor: 120, lineWidth: 0.15, textColor: 20, valign: "top" },
      headStyles: { fillColor: 235, textColor: 20, fontStyle: "bold" },
      head: [["Meal", ...DOW]],
      body: (["Breakfast", "Lunch", "Dinner"] as const).map((meal) => [
        meal, ...days.slice(w * 7, w * 7 + 7).map((d) => list(d.meals[meal])),
      ]),
      columnStyles: { 0: { fontStyle: "bold", cellWidth: 18 } },
    });
    const y = doc.internal.pageSize.getHeight() - 16;
    doc.setFontSize(9);
    doc.text("Dietitian signature: ________________________________   Credentials: __________   Date: ____________", 14, y);
    if (approval) {
      doc.setFontSize(7);
      doc.text(`On file: approved by ${approval.dietitianName} on ${approval.approvedOn}`, 14, y + 5);
    }
  }
  doc.save("cycle-menu.pdf");
}

/** Substitution log, kept at least 3 months. */
export async function printSubstitutions(rows: Doc<"meal_substitutions">[], locationName: string) {
  const { jsPDF: PDF, autoTable } = await loadPdf();
  const doc = new PDF({ unit: "mm", format: "letter" });
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("Menu Substitution Log", 14, 16);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(`${locationName}    ${MENU_RULE}    Printed ${new Date().toLocaleDateString()}`, 14, 23);
  autoTable(doc, {
    startY: 28,
    theme: "grid",
    styles: { fontSize: 8, cellPadding: 1.5, lineColor: 120, lineWidth: 0.15, textColor: 20 },
    headStyles: { fillColor: 235, textColor: 20, fontStyle: "bold" },
    head: [["Date", "Meal", "Planned", "Served instead", "Reason", "Recorded by"]],
    body: [...rows].sort((a, b) => a.date.localeCompare(b.date)).map((r) => [r.date, r.meal, r.planned, r.served, r.reason ?? "", r.recordedByName]),
  });
  doc.save(`substitution-log-${locationName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "community"}.pdf`);
}
