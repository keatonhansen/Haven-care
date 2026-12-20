import type { jsPDF } from "jspdf";
import { loadPdf } from "@/lib/pdf.ts";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { NOTICE_HOURS } from "@/convex/servicePlanLogic.ts";
import { fmtDay } from "./due-styles.ts";

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const stamp = (iso: string | undefined) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "");

function header(doc: jsPDF, title: string, line: string) {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text(title, 14, 16);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(line, 14, 23);
}

const tableStyle = {
  theme: "grid" as const,
  styles: { fontSize: 8, cellPadding: 1.5, lineColor: 120, lineWidth: 0.15, textColor: 20, valign: "top" as const },
  headStyles: { fillColor: 235, textColor: 20, fontStyle: "bold" as const },
  margin: { left: 14, right: 14 },
};

/** Laid out like the Utah DHHS Assisted Living Service Plan form. */
export async function printServicePlan(plan: Pick<Doc<"service_plans">, "planDate" | "items" | "coordinatorName" | "signedAt">, residentName: string) {
  const { jsPDF: PDF, autoTable } = await loadPdf();
  const doc = new PDF({ unit: "mm", format: "letter", orientation: "landscape" });
  header(doc, "Assisted Living Service Plan", `Resident: ${residentName}    Date plan developed: ${fmtDay(plan.planDate)}`);
  autoTable(doc, {
    ...tableStyle,
    startY: 28,
    head: [["Service to be provided", "Person(s) providing the service", "How the services will be provided", "Frequency of service", "Changes and reason for change"]],
    body: plan.items.map((i) => [
      i.discontinued ? `${i.service} (stopped)` : i.service, i.provider, i.method, i.frequency, i.changeReason ?? "",
    ]),
  });
  const y = ((doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 150) + 10;
  doc.setFontSize(9);
  doc.text(`Service coordinator's signature: ${plan.coordinatorName ?? "Not signed (draft)"}`, 14, y);
  doc.text(`Date: ${stamp(plan.signedAt)}`, 190, y);
  doc.save(`service-plan-${slug(residentName)}-${plan.planDate}.pdf`);
}

/** Laid out like the Utah DHHS Significant Change Log, plus the responsible-party notice. */
export async function printChangeLog(rows: Doc<"significant_changes">[], residentName: string, room: string | null) {
  const { jsPDF: PDF, autoTable } = await loadPdf();
  const doc = new PDF({ unit: "mm", format: "letter", orientation: "landscape" });
  header(doc, "Significant Change Log", `Resident: ${residentName}${room ? `    Room: ${room}` : ""}    Responsible party notice within ${NOTICE_HOURS} hours`);
  autoTable(doc, {
    ...tableStyle,
    startY: 28,
    head: [["Date", "Resident", "Room #", "Significant change / concern", "Intervention", "Staff name / position", "Responsible party told", "RN signature"]],
    body: rows.map((r) => [
      stamp(r.observedAt), residentName, room ?? "", r.change, r.intervention, `${r.staffName} / ${r.staffPosition}`,
      r.notifiedAt ? `${r.notifiedName} (${r.notifiedMethod?.replace("_", " ")}) ${stamp(r.notifiedAt)}` : "Not yet",
      r.rnName ? `${r.rnName} ${stamp(r.rnSignedAt)}` : "",
    ]),
    columnStyles: { 0: { cellWidth: 26 }, 1: { cellWidth: 26 }, 2: { cellWidth: 14 } },
  });
  doc.save(`significant-change-log-${slug(residentName)}.pdf`);
}
