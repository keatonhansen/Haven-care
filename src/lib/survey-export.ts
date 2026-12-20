import type { jsPDF } from "jspdf";
import { loadPdf, type AutoTable } from "@/lib/pdf.ts";
import Papa from "papaparse";

/** One printable table with a short summary, reused for screen, CSV and PDF */
export type ReportSection = {
  title: string;
  summary: string[];
  head: string[];
  body: string[][];
  emptyText: string;
  /** Start this section on a new page even in continuous reports */
  newPage?: boolean;
};

const BRAND: [number, number, number] = [38, 62, 107];
const PAGE_W = 297; // A4 landscape

function header(doc: jsPDF, title: string, subtitle: string, kicker: string) {
  doc.setFillColor(...BRAND);
  doc.rect(0, 0, PAGE_W, 18, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("The Abbington", 14, 8);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.text(kicker, 14, 13);
  doc.setTextColor(0, 0, 0);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text(title, 14, 29);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(90, 90, 90);
  doc.text(subtitle, 14, 35);
  doc.text(`Generated ${new Date().toLocaleString()}`, PAGE_W - 14, 35, { align: "right" });
}

function footer(doc: jsPDF, preparedBy: string) {
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(7.5);
    doc.setTextColor(150, 150, 150);
    doc.text(`Prepared by ${preparedBy} · Confidential resident and staff information`, 14, 203);
    doc.text(`Page ${i} of ${pages}`, PAGE_W - 14, 203, { align: "right" });
  }
}

function lastY(doc: jsPDF) {
  return (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 40;
}

function writeSection(doc: jsPDF, autoTable: AutoTable, section: ReportSection, startY: number) {
  let y = startY;
  if (y > 170) {
    doc.addPage();
    y = 20;
  }
  doc.setTextColor(0, 0, 0);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11.5);
  doc.text(section.title, 14, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(70, 70, 70);
  const summary = doc.splitTextToSize(section.summary.join("   |   "), PAGE_W - 28) as string[];
  doc.text(summary, 14, y + 5);
  y += 7 + summary.length * 3.6;

  autoTable(doc, {
    startY: y,
    head: [section.head],
    body: section.body.length > 0 ? section.body : [[{ content: section.emptyText, colSpan: section.head.length, styles: { halign: "center", textColor: [120, 120, 120] } }]],
    theme: "grid",
    headStyles: { fillColor: BRAND, textColor: 255, fontStyle: "bold", fontSize: 7.5 },
    bodyStyles: { fontSize: 7.5, cellPadding: 1.6, valign: "top" },
    alternateRowStyles: { fillColor: [246, 247, 250] },
    margin: { left: 14, right: 14, top: 20 },
  });
  return lastY(doc) + 10;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

/** One section, or a full survey packet when several are passed */
export async function exportSectionsPDF(
  title: string,
  subtitle: string,
  sections: ReportSection[],
  preparedBy: string,
  opts: { kicker?: string; continuous?: boolean } = {},
) {
  const { jsPDF: PDF, autoTable } = await loadPdf();
  const doc = new PDF({ orientation: "landscape" });
  header(doc, title, subtitle, opts.kicker ?? "State survey documentation");
  let y = 45;
  sections.forEach((s, i) => {
    // Survey packets put each section on its own page; short reports can flow continuously
    if (i > 0 && (!opts.continuous || s.newPage)) {
      doc.addPage();
      y = 20;
    }
    y = writeSection(doc, autoTable, s, y);
  });
  footer(doc, preparedBy);
  doc.save(`${slug(title)}-${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function exportSectionCSV(section: ReportSection) {
  const csv = Papa.unparse({ fields: section.head, data: section.body });
  // BOM so Excel opens UTF-8 names correctly
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${slug(section.title)}-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}
