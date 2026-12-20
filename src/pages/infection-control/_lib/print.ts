import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { INFECTION_LABELS, ISOLATION_LABELS, type MonthlySummary } from "@/convex/infectionControlLogic.ts";
import { loadPdf } from "@/lib/pdf.ts";
import { dayText } from "./format.ts";

type Report = { locationName: string; census: number; summary: MonthlySummary; cases: Doc<"infection_cases">[] };

/** Monthly infection surveillance report for the QA committee and surveyors. */
export async function printMonthlyReport(monthLabel: string, report: Report) {
  const { jsPDF: PDF, autoTable } = await loadPdf();
  const doc = new PDF({ orientation: "landscape", unit: "mm", format: "letter" });
  const { summary: s } = report;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text(`Infection Control Report – ${monthLabel}`, 14, 18);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`${report.locationName} · Census ${report.census} · Printed ${new Date().toLocaleDateString()}`, 14, 25);

  autoTable(doc, {
    startY: 31,
    head: [["Total cases", "Residents", "Staff", "Rate / 100 residents", "On antibiotics", "Isolated", "Hospitalized", "Still active"]],
    body: [[s.total, s.residents, s.staff, s.ratePer100 ?? "–", s.onAntibiotics, s.isolated, s.hospitalized, s.stillActive].map(String)],
    theme: "grid",
    styles: { fontSize: 9, halign: "center" },
    headStyles: { fillColor: [180, 83, 9] },
    margin: { left: 14, right: 14 },
  });

  const cursor = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 50;
  autoTable(doc, {
    startY: cursor + 6,
    head: [["Infection type", "Residents", "Staff"]],
    body: s.byType.map((r) => [INFECTION_LABELS[r.infectionType], String(r.residents), String(r.staff)]),
    theme: "grid",
    styles: { fontSize: 9 },
    headStyles: { fillColor: [180, 83, 9] },
    margin: { left: 14, right: 14 },
    tableWidth: 120,
  });

  const cursor2 = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 80;
  autoTable(doc, {
    startY: cursor2 + 6,
    head: [["Onset", "Name", "Type", "Symptoms", "Lab", "Antibiotic", "Isolation", "Outcome"]],
    body: report.cases.map((c) => [
      dayText(c.onsetDate),
      `${c.personName}${c.personType === "staff" ? " (staff)" : c.unitNumber ? ` (Apt ${c.unitNumber})` : ""}`,
      INFECTION_LABELS[c.infectionType],
      c.symptoms,
      c.cultureResult ?? "",
      c.antibiotic ?? "",
      c.isolationType ? ISOLATION_LABELS[c.isolationType] : "",
      c.status === "resolved" && c.resolvedDate ? `Resolved ${dayText(c.resolvedDate)}` : c.hospitalized ? "Active, hospitalized" : "Active",
    ]),
    theme: "grid",
    styles: { fontSize: 8, cellPadding: 1.5 },
    headStyles: { fillColor: [180, 83, 9] },
    columnStyles: { 0: { cellWidth: 24 }, 3: { cellWidth: 60 } },
    margin: { left: 14, right: 14 },
  });

  doc.save(`infection-report-${monthLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.pdf`);
}
