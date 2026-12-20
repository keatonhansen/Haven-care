import type { jsPDF } from "jspdf";
import { loadPdf } from "@/lib/pdf.ts";
import Papa from "papaparse";

const BRAND_COLOR: [number, number, number] = [74, 85, 104]; // slate-600ish
const ACCENT_COLOR: [number, number, number] = [160, 124, 92]; // warm brand accent

function addHeader(doc: jsPDF, title: string, subtitle: string) {
  // Header bar
  doc.setFillColor(...BRAND_COLOR);
  doc.rect(0, 0, 210, 22, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("The Abbington at St. George", 14, 9);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text("St. George CRM", 14, 15);

  // Report title
  doc.setTextColor(0, 0, 0);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text(title, 14, 34);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(100, 100, 100);
  doc.text(subtitle, 14, 41);
  doc.text(`Generated: ${new Date().toLocaleString()}`, 196, 41, { align: "right" });

  // Divider
  doc.setDrawColor(...ACCENT_COLOR);
  doc.setLineWidth(0.5);
  doc.line(14, 44, 196, 44);
}

function addFooter(doc: jsPDF) {
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(160, 160, 160);
    doc.text(`Page ${i} of ${pages}`, 196, 290, { align: "right" });
    doc.text("The Abbington at St. George — Confidential", 14, 290);
  }
}

// ─── Census PDF ────────────────────────────────────────────────────────────

type CensusRow = { name: string; unit: string; careLevel: string; moveInDate: string };
type CensusData = {
  totalResidents: number;
  stageGroups: Record<string, number>;
  careLevelGroups: Record<string, number>;
  residents: CensusRow[];
};

export async function exportCensusPDF(data: CensusData) {
  const { jsPDF: PDF, autoTable } = await loadPdf();
  const doc = new PDF();
  addHeader(doc, "Census Report", `Current as of ${new Date().toLocaleDateString()}`);

  // Summary stats
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.setFont("helvetica", "bold");
  doc.text(`Total Current Residents: ${data.totalResidents}`, 14, 52);

  // Stage breakdown
  const stageY = 58;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(80, 80, 80);
  const stages = Object.entries(data.stageGroups)
    .map(([s, c]) => `${s.replace("_", " ")}: ${c}`)
    .join("   |   ");
  doc.text(stages, 14, stageY);

  // Residents table
  autoTable(doc, {
    startY: stageY + 6,
    head: [["Resident Name", "Unit", "Care Level", "Move-In Date"]],
    body: data.residents.map((r) => [r.name, r.unit, r.careLevel, r.moveInDate]),
    theme: "striped",
    headStyles: { fillColor: BRAND_COLOR, textColor: 255, fontStyle: "bold", fontSize: 9 },
    bodyStyles: { fontSize: 9 },
    alternateRowStyles: { fillColor: [248, 248, 248] },
    margin: { left: 14, right: 14 },
  });

  addFooter(doc);
  doc.save(`census-report-${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function exportCensusCSV(data: CensusData) {
  const csv = Papa.unparse(data.residents.map((r) => ({
    "Resident Name": r.name,
    "Unit": r.unit,
    "Care Level": r.careLevel,
    "Move-In Date": r.moveInDate,
  })));
  downloadCSV(csv, `census-report-${new Date().toISOString().slice(0, 10)}.csv`);
}

// ─── Move-In/Out PDF ────────────────────────────────────────────────────────

type MoveRow = { name: string; unit: string; careLevel?: string; moveInDate?: string; moveOutDate?: string; source?: string };
type MoveData = {
  moveInCount: number;
  moveOutCount: number;
  netChange: number;
  moveIns: MoveRow[];
  moveOuts: MoveRow[];
};

export async function exportMoveInOutPDF(data: MoveData, startDate: string, endDate: string) {
  const { jsPDF: PDF, autoTable } = await loadPdf();
  const doc = new PDF();
  addHeader(doc, "Move-In / Move-Out Summary", `${startDate} to ${endDate}`);

  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.setFont("helvetica", "normal");
  doc.text(`Move-Ins: ${data.moveInCount}   |   Move-Outs: ${data.moveOutCount}   |   Net Change: ${data.netChange >= 0 ? "+" : ""}${data.netChange}`, 14, 52);

  let cursor = 58;

  if (data.moveIns.length > 0) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text("Move-Ins", 14, cursor);
    cursor += 4;
    autoTable(doc, {
      startY: cursor,
      head: [["Name", "Unit", "Care Level", "Move-In Date", "Source"]],
      body: data.moveIns.map((r) => [r.name, r.unit, r.careLevel ?? "—", r.moveInDate ?? "—", r.source ?? "—"]),
      theme: "striped",
      headStyles: { fillColor: [56, 142, 60], textColor: 255, fontStyle: "bold", fontSize: 9 },
      bodyStyles: { fontSize: 9 },
      margin: { left: 14, right: 14 },
    });
    cursor = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;
  }

  if (data.moveOuts.length > 0) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(0, 0, 0);
    doc.text("Move-Outs", 14, cursor);
    cursor += 4;
    autoTable(doc, {
      startY: cursor,
      head: [["Name", "Unit", "Move-Out Date"]],
      body: data.moveOuts.map((r) => [r.name, r.unit, r.moveOutDate ?? "—"]),
      theme: "striped",
      headStyles: { fillColor: [198, 40, 40], textColor: 255, fontStyle: "bold", fontSize: 9 },
      bodyStyles: { fontSize: 9 },
      margin: { left: 14, right: 14 },
    });
  }

  addFooter(doc);
  doc.save(`move-in-out-${startDate}-to-${endDate}.pdf`);
}

export function exportMoveInOutCSV(data: MoveData) {
  const rows = [
    ...data.moveIns.map((r) => ({ Type: "Move-In", Name: r.name, Unit: r.unit, "Care Level": r.careLevel ?? "", Date: r.moveInDate ?? "", Source: r.source ?? "" })),
    ...data.moveOuts.map((r) => ({ Type: "Move-Out", Name: r.name, Unit: r.unit, "Care Level": "", Date: r.moveOutDate ?? "", Source: "" })),
  ];
  downloadCSV(Papa.unparse(rows), `move-in-out-${new Date().toISOString().slice(0, 10)}.csv`);
}

// ─── Document Completion PDF ────────────────────────────────────────────────

type DocRow = { name: string; unit: string; total: number; completed: number; pending: number; completionPct: number };
type DocData = { rows: DocRow[]; avgCompletion: number };

export async function exportDocCompletionPDF(data: DocData) {
  const { jsPDF: PDF, autoTable } = await loadPdf();
  const doc = new PDF();
  addHeader(doc, "Document Completion Report", `Current Residents — Average: ${data.avgCompletion}%`);

  autoTable(doc, {
    startY: 50,
    head: [["Resident", "Unit", "Total Docs", "Completed", "Pending", "% Complete"]],
    body: data.rows.map((r) => [r.name, r.unit, r.total, r.completed, r.pending, `${r.completionPct}%`]),
    theme: "striped",
    headStyles: { fillColor: BRAND_COLOR, textColor: 255, fontStyle: "bold", fontSize: 9 },
    bodyStyles: { fontSize: 9 },
    columnStyles: {
      5: {
        halign: "center",
        fontStyle: "bold",
      },
    },
    didParseCell: (hookData) => {
      if (hookData.column.index === 5 && hookData.section === "body") {
        const pct = parseInt(String(hookData.cell.raw), 10);
        if (pct === 100) hookData.cell.styles.textColor = [39, 174, 96];
        else if (pct < 50) hookData.cell.styles.textColor = [198, 40, 40];
      }
    },
    margin: { left: 14, right: 14 },
  });

  addFooter(doc);
  doc.save(`doc-completion-${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function exportDocCompletionCSV(data: DocData) {
  const csv = Papa.unparse(data.rows.map((r) => ({
    "Resident": r.name, "Unit": r.unit,
    "Total Docs": r.total, "Completed": r.completed, "Pending": r.pending, "% Complete": `${r.completionPct}%`,
  })));
  downloadCSV(csv, `doc-completion-${new Date().toISOString().slice(0, 10)}.csv`);
}

// ─── Incident Summary PDF ──────────────────────────────────────────────────

type IncidentRow = { date: string; resident: string; type: string; severity: string; status: string; description: string };
type IncidentData = {
  total: number; open: number; closed: number;
  byType: Record<string, number>;
  bySeverity: Record<string, number>;
  rows: IncidentRow[];
};

export async function exportIncidentPDF(data: IncidentData, startDate: string, endDate: string) {
  const { jsPDF: PDF, autoTable } = await loadPdf();
  const doc = new PDF();
  addHeader(doc, "Incident Summary Report", `${startDate} to ${endDate}`);

  doc.setFontSize(9);
  doc.setTextColor(60, 60, 60);
  doc.text(`Total: ${data.total}   |   Open: ${data.open}   |   Closed: ${data.closed}`, 14, 52);

  autoTable(doc, {
    startY: 57,
    head: [["Date", "Resident", "Type", "Severity", "Status", "Description"]],
    body: data.rows.map((r) => [r.date, r.resident, r.type.replace("_", " "), r.severity, r.status.replace("_", " "), r.description]),
    theme: "striped",
    headStyles: { fillColor: BRAND_COLOR, textColor: 255, fontStyle: "bold", fontSize: 8 },
    bodyStyles: { fontSize: 8 },
    columnStyles: { 5: { cellWidth: 55 } },
    margin: { left: 14, right: 14 },
  });

  addFooter(doc);
  doc.save(`incident-summary-${startDate}-to-${endDate}.pdf`);
}

export function exportIncidentCSV(data: IncidentData) {
  const csv = Papa.unparse(data.rows.map((r) => ({
    Date: r.date, Resident: r.resident, Type: r.type,
    Severity: r.severity, Status: r.status, Description: r.description,
  })));
  downloadCSV(csv, `incidents-${new Date().toISOString().slice(0, 10)}.csv`);
}

// ─── Billing Summary PDF ────────────────────────────────────────────────────

type BillingRow = { invoiceNumber: string; resident: string; periodStart: string; periodEnd: string; total: number; status: string; dueDate: string };
type BillingData = {
  totalBilled: number; totalPaid: number; totalOutstanding: number; invoiceCount: number;
  rows: BillingRow[];
};

export async function exportBillingPDF(data: BillingData, startDate: string, endDate: string) {
  const { jsPDF: PDF, autoTable } = await loadPdf();
  const doc = new PDF();
  addHeader(doc, "Billing Summary Report", `${startDate} to ${endDate}`);

  doc.setFontSize(9);
  doc.setTextColor(60, 60, 60);
  doc.text(
    `Total Billed: $${data.totalBilled.toLocaleString()}   |   Paid: $${data.totalPaid.toLocaleString()}   |   Outstanding: $${data.totalOutstanding.toLocaleString()}`,
    14, 52
  );

  autoTable(doc, {
    startY: 57,
    head: [["Invoice #", "Resident", "Period", "Total", "Status", "Due Date"]],
    body: data.rows.map((r) => [
      r.invoiceNumber, r.resident,
      `${r.periodStart} – ${r.periodEnd}`,
      `$${r.total.toLocaleString()}`,
      r.status, r.dueDate,
    ]),
    theme: "striped",
    headStyles: { fillColor: BRAND_COLOR, textColor: 255, fontStyle: "bold", fontSize: 9 },
    bodyStyles: { fontSize: 9 },
    columnStyles: { 3: { halign: "right" } },
    margin: { left: 14, right: 14 },
  });

  addFooter(doc);
  doc.save(`billing-summary-${startDate}-to-${endDate}.pdf`);
}

export function exportBillingCSV(data: BillingData) {
  const csv = Papa.unparse(data.rows.map((r) => ({
    "Invoice #": r.invoiceNumber, "Resident": r.resident,
    "Period Start": r.periodStart, "Period End": r.periodEnd,
    "Total": `$${r.total}`, "Status": r.status, "Due Date": r.dueDate,
  })));
  downloadCSV(csv, `billing-${new Date().toISOString().slice(0, 10)}.csv`);
}

// ─── Pipeline PDF ────────────────────────────────────────────────────────────

type PipelineRow = { name: string; stage: string; source: string; created: string; moveInDate: string };
type PipelineData = {
  total: number; conversionRate: number;
  bySource: Record<string, number>;
  byStage: Record<string, number>;
  rows: PipelineRow[];
};

export async function exportPipelinePDF(data: PipelineData, startDate: string, endDate: string) {
  const { jsPDF: PDF, autoTable } = await loadPdf();
  const doc = new PDF();
  addHeader(doc, "Pipeline Report", `Leads created ${startDate} to ${endDate}`);

  doc.setFontSize(9);
  doc.setTextColor(60, 60, 60);
  doc.text(`Total Leads: ${data.total}   |   Conversion Rate: ${data.conversionRate}%`, 14, 52);

  autoTable(doc, {
    startY: 57,
    head: [["Name", "Stage", "Source", "Created", "Move-In Date"]],
    body: data.rows.map((r) => [r.name, r.stage.replace("_", " "), r.source, r.created, r.moveInDate]),
    theme: "striped",
    headStyles: { fillColor: BRAND_COLOR, textColor: 255, fontStyle: "bold", fontSize: 9 },
    bodyStyles: { fontSize: 9 },
    margin: { left: 14, right: 14 },
  });

  addFooter(doc);
  doc.save(`pipeline-${startDate}-to-${endDate}.pdf`);
}

export function exportPipelineCSV(data: PipelineData) {
  const csv = Papa.unparse(data.rows.map((r) => ({
    Name: r.name, Stage: r.stage, Source: r.source, Created: r.created, "Move-In Date": r.moveInDate,
  })));
  downloadCSV(csv, `pipeline-${new Date().toISOString().slice(0, 10)}.csv`);
}

// ─── Helper ────────────────────────────────────────────────────────────────

function downloadCSV(csv: string, filename: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
