import type { jsPDF } from "jspdf";
import { loadPdf } from "@/lib/pdf.ts";
import { money } from "@/convex/trustLogic.ts";

type StatementRow = { date: string; kind: "deposit" | "withdrawal"; method: string; description: string; amountCents: number; balanceAfter: number; witnessName?: string };
export type StatementData = {
  residentName: string; room: string | null; poaName: string | null; locationName: string;
  start: string; end: string; opening: number; closing: number; deposits: number; withdrawals: number; rows: StatementRow[];
};

/** Quarterly personal funds statement for the resident, family and surveyors. */
export async function printStatement(d: StatementData, quarterLabel: string) {
  const { jsPDF: PDF, autoTable } = await loadPdf();
  const doc = new PDF({ unit: "mm", format: "letter" });
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text("Resident Personal Funds Statement", 14, 16);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(`The Abbington · ${d.locationName}`, 14, 22);
  doc.text(`${d.residentName}${d.room ? ` · Apt ${d.room}` : ""}${d.poaName ? ` · Responsible party: ${d.poaName}` : ""}`, 14, 27);
  doc.text(`${quarterLabel} (${d.start} to ${d.end}) · Printed ${new Date().toLocaleDateString()}`, 14, 32);

  autoTable(doc, {
    startY: 37,
    theme: "plain",
    styles: { fontSize: 9, cellPadding: 1 },
    body: [
      ["Opening balance", money(d.opening)],
      ["Deposits", money(d.deposits)],
      ["Withdrawals", `-${money(d.withdrawals)}`],
      ["Closing balance", money(d.closing)],
    ],
    columnStyles: { 0: { fontStyle: "bold", cellWidth: 40 }, 1: { halign: "right", cellWidth: 30 } },
  });
  const y = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4;
  autoTable(doc, {
    startY: y,
    theme: "grid",
    styles: { fontSize: 8, cellPadding: 1.5, lineColor: 120, lineWidth: 0.15, textColor: 20 },
    headStyles: { fillColor: 235, textColor: 20, fontStyle: "bold" },
    head: [["Date", "Description", "Method", "Deposit", "Withdrawal", "Balance"]],
    body: d.rows.length === 0
      ? [[{ content: "No activity this quarter", colSpan: 6, styles: { halign: "center", textColor: 110 } }]]
      : d.rows.map((r) => [
          r.date,
          r.witnessName ? `${r.description} (co-signed: ${r.witnessName})` : r.description,
          r.method,
          r.kind === "deposit" ? money(r.amountCents) : "",
          r.kind === "withdrawal" ? money(r.amountCents) : "",
          money(r.balanceAfter),
        ]),
    columnStyles: { 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" } },
  });
  const sy = doc.internal.pageSize.getHeight() - 20;
  doc.setFontSize(9);
  doc.text("Prepared by: ______________________________   Date: ____________", 14, sy);
  doc.text("Resident / responsible party: ______________________________   Date: ____________", 14, sy + 7);
  doc.save(`funds-statement-${d.residentName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${d.start.slice(0, 7)}.pdf`);
}
