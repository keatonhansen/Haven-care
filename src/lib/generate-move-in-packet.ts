/**
 * Generates a move-in packet PDF for a resident using jsPDF.
 * Lists all document statuses and signing history in a printable summary.
 */

import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { DOCUMENT_TYPES, STATUS_CONFIG, requiredDocsFor, type DocStatus } from "@/lib/document-types.ts";

type DocRecord = Doc<"documents">;
type SignRequest = Doc<"sign_requests">;

interface GeneratePacketOptions {
  lead: Doc<"leads">;
  docs: DocRecord[];
  signRequests: SignRequest[];
}

export function generateMoveInPacket({ lead, docs, signRequests }: GeneratePacketOptions): void {
  // Dynamic import to keep the bundle lean
  void import("jspdf").then(({ jsPDF }) => {
    const pdf = new jsPDF({ orientation: "portrait", unit: "pt", format: "letter" });

    const PAGE_W = 612;
    const MARGIN = 48;
    const CONTENT_W = PAGE_W - MARGIN * 2;
    let y = MARGIN;

    // ── Header ──────────────────────────────────────────────────────────────
    pdf.setFillColor(28, 50, 74);
    pdf.rect(0, 0, PAGE_W, 80, "F");

    pdf.setTextColor(255, 255, 255);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(20);
    pdf.text("The Abbington at St. George", MARGIN, 34);

    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(11);
    pdf.text("Move-In Document Packet", MARGIN, 54);

    const printDate = new Date().toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
    });
    pdf.setFontSize(9);
    pdf.text(`Generated: ${printDate}`, PAGE_W - MARGIN, 54, { align: "right" });

    y = 100;

    // ── Resident Info ────────────────────────────────────────────────────────
    pdf.setTextColor(0, 0, 0);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(14);
    pdf.text(`${lead.firstName} ${lead.lastName}`, MARGIN, y);
    y += 18;

    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(10);
    pdf.setTextColor(80, 80, 80);
    const infoLine: string[] = [];
    if (lead.unitNumber) infoLine.push(`Unit: ${lead.unitNumber}`);
    if (lead.phone) infoLine.push(`Phone: ${lead.phone}`);
    if (lead.email) infoLine.push(`Email: ${lead.email}`);
    if (infoLine.length) {
      pdf.text(infoLine.join("   ·   "), MARGIN, y);
      y += 14;
    }

    const stageLabel = lead.stage.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    pdf.text(`Stage: ${stageLabel}`, MARGIN, y);
    y += 24;

    // ── Progress Summary ─────────────────────────────────────────────────────
    const required = requiredDocsFor(lead.careLevel);
    const completed = required.filter((d) => {
      const rec = docs.find((r) => r.docType === d.key);
      return rec?.status === "signed" || rec?.status === "received";
    });
    const pct = required.length > 0 ? Math.round((completed.length / required.length) * 100) : 0;

    // Progress bar background
    pdf.setFillColor(230, 230, 230);
    pdf.roundedRect(MARGIN, y, CONTENT_W, 10, 5, 5, "F");

    // Progress bar fill
    const fillW = (pct / 100) * CONTENT_W;
    const fillColor = pct === 100 ? [34, 197, 94] : [59, 130, 246];
    pdf.setFillColor(fillColor[0], fillColor[1], fillColor[2]);
    if (fillW > 0) pdf.roundedRect(MARGIN, y, fillW, 10, 5, 5, "F");

    y += 18;
    pdf.setFontSize(9);
    pdf.setTextColor(80, 80, 80);
    pdf.text(`${completed.length} of ${required.length} required documents complete (${pct}%)`, MARGIN, y);
    y += 20;

    // ── Document Status Table ─────────────────────────────────────────────────
    // Section header
    pdf.setFillColor(245, 247, 250);
    pdf.rect(MARGIN, y - 4, CONTENT_W, 20, "F");
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(10);
    pdf.setTextColor(0, 0, 0);
    pdf.text("Document Checklist", MARGIN + 6, y + 10);
    y += 24;

    // Column headers
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(8);
    pdf.setTextColor(120, 120, 120);
    pdf.text("DOCUMENT", MARGIN, y);
    pdf.text("CATEGORY", MARGIN + 210, y);
    pdf.text("STATUS", MARGIN + 350, y);
    pdf.text("DATE", MARGIN + 440, y);
    y += 6;

    pdf.setDrawColor(210, 210, 210);
    pdf.line(MARGIN, y, MARGIN + CONTENT_W, y);
    y += 10;

    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9);

    for (const dt of DOCUMENT_TYPES) {
      if (y > 720) {
        pdf.addPage();
        y = MARGIN + 20;
      }

      const rec = docs.find((r) => r.docType === dt.key);
      const status: DocStatus = rec?.status ?? "not_started";
      const statusLabel = STATUS_CONFIG[status].label;

      // Row shading for completed
      if (status === "signed" || status === "received") {
        pdf.setFillColor(240, 253, 244);
        pdf.rect(MARGIN, y - 8, CONTENT_W, 16, "F");
      }

      pdf.setTextColor(0, 0, 0);
      pdf.text(dt.label, MARGIN, y);
      pdf.setTextColor(100, 100, 100);
      pdf.text(dt.category, MARGIN + 210, y);

      // Status colored text
      const statusColors: Record<DocStatus, [number, number, number]> = {
        not_started: [150, 150, 150],
        sent: [37, 99, 235],
        signed: [109, 40, 217],
        received: [22, 163, 74],
        na: [150, 150, 150],
      };
      const [r2, g2, b2] = statusColors[status];
      pdf.setTextColor(r2, g2, b2);
      pdf.text(statusLabel, MARGIN + 350, y);

      pdf.setTextColor(120, 120, 120);
      const dateStr =
        rec?.signedAt
          ? new Date(rec.signedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
          : rec?.sentAt
          ? new Date(rec.sentAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
          : "—";
      pdf.text(dateStr, MARGIN + 440, y);

      y += 16;
    }

    // ── Signature History ─────────────────────────────────────────────────────
    if (signRequests.length > 0) {
      y += 10;
      if (y > 680) {
        pdf.addPage();
        y = MARGIN + 20;
      }

      pdf.setFillColor(245, 247, 250);
      pdf.rect(MARGIN, y - 4, CONTENT_W, 20, "F");
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(10);
      pdf.setTextColor(0, 0, 0);
      pdf.text("E-Signature History", MARGIN + 6, y + 10);
      y += 24;

      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(8);
      pdf.setTextColor(120, 120, 120);
      pdf.text("DOCUMENT", MARGIN, y);
      pdf.text("SENT TO", MARGIN + 200, y);
      pdf.text("STATUS", MARGIN + 370, y);
      pdf.text("SIGNED DATE", MARGIN + 450, y);
      y += 6;
      pdf.setDrawColor(210, 210, 210);
      pdf.line(MARGIN, y, MARGIN + CONTENT_W, y);
      y += 10;

      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(9);

      for (const req of signRequests) {
        if (y > 720) {
          pdf.addPage();
          y = MARGIN + 20;
        }
        pdf.setTextColor(0, 0, 0);
        pdf.text(req.docLabel, MARGIN, y);
        pdf.setTextColor(80, 80, 80);
        pdf.text(`${req.recipientName}`, MARGIN + 200, y);
        const sColor = req.status === "signed" ? [22, 163, 74] : req.status === "expired" ? [150, 150, 150] : [37, 99, 235];
        pdf.setTextColor(sColor[0], sColor[1], sColor[2]);
        pdf.text(req.status.charAt(0).toUpperCase() + req.status.slice(1), MARGIN + 370, y);
        pdf.setTextColor(120, 120, 120);
        const signedStr = req.signedAt
          ? new Date(req.signedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
          : "—";
        pdf.text(signedStr, MARGIN + 450, y);
        y += 16;
      }
    }

    // ── Footer ────────────────────────────────────────────────────────────────
    const totalPages = pdf.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
      pdf.setPage(i);
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(8);
      pdf.setTextColor(160, 160, 160);
      pdf.text(
        `The Abbington at St. George – Confidential`,
        MARGIN,
        776,
      );
      pdf.text(`Page ${i} of ${totalPages}`, PAGE_W - MARGIN, 776, { align: "right" });
    }

    // Save
    const fileName = `move-in-packet-${lead.firstName}-${lead.lastName}.pdf`
      .toLowerCase()
      .replace(/\s+/g, "-");
    pdf.save(fileName);
  });
}
