import type { jsPDF } from "jspdf";
import { loadPdf } from "@/lib/pdf.ts";
import { format } from "date-fns";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api.js";
import {
  ADL_ITEMS, ADL_LEVELS, ASSESSMENT_TYPES, CONTINENCE, CREDENTIALS, CRITERIA, MED_LEVELS, NURSING_TASKS,
  RESPONSIBLE, SIDE_RAILS, STATE_AREAS,
} from "@/convex/stateAssessmentLogic.ts";

export type FullAssessment = NonNullable<FunctionReturnType<typeof api.stateAssessments.get>>;

const day = (d: string | null | undefined) => (d ? format(new Date(`${d}T12:00:00`), "MMM d, yyyy") : "—");
const level = (a: FullAssessment, key: string) => {
  const l = a.levels[key];
  return l ? ADL_LEVELS[l] : "—";
};
const yesNo = (b: boolean | undefined) => (b === undefined ? "—" : b ? "Yes" : "No");

/** Prints the assessment in the order of the Utah DHHS Type I & II resident assessment form. */
export async function printStateAssessment(a: FullAssessment) {
  const { jsPDF: PDF, autoTable } = await loadPdf();
  const doc = new PDF({ unit: "mm", format: "letter" });
  const left = 16;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("Assisted Living Facility Type I & II Resident Assessment", left, 18);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(
    `Resident: ${a.residentName}    DOB: ${day(a.dateOfBirth)}    Admission: ${day(a.moveInDate)}    Assessment date: ${day(a.assessmentDate)}    Type: ${ASSESSMENT_TYPES[a.assessmentType]}`,
    left, 25,
  );

  const n = (key: string) => a.narratives[key] ?? "";
  const rows: string[][] = [
    ["Medication assistance (f)", a.medicationLevel ? MED_LEVELS[a.medicationLevel].label : "—", n("medication") + (a.medicationLevel === "family" ? `\nFamily waiver on file: ${yesNo(a.familyWaiverOnFile)}` : "")],
    ["Communication (a)", level(a, "communication"), n("communication")],
    ["Memory / daily decisions (g)", `Decisions: ${level(a, "decisions")}`, n("memory")],
    ...ADL_ITEMS.map((i) => [`ADL: ${i.label} (i)`, level(a, i.key), ""]),
    ["ADL notes (i)", "", n("adls")],
    ["Continence (c)", a.continence ? CONTINENCE[a.continence] : "—", n("continence")],
    ["Mood and behavior (h)", "", n("mood")],
    ["Related diagnoses (e)", "", n("diagnoses")],
    ["Assistive devices (b)", "", n("assistive_devices")],
    ["Prosthetics (j)", "", n("prosthetics")],
    ...NURSING_TASKS.map((t) => [`${t.label} (k)`, a.nursingTasks[t.key] ? RESPONSIBLE[a.nursingTasks[t.key]] : "—", ""]),
    [
      "Side rail / bed cane (k)",
      a.sideRail ? SIDE_RAILS[a.sideRail] : "—",
      a.sideRail && a.sideRail !== "none"
        ? `Cognitively able to use: ${yesNo(a.sideRailCognitiveOk)}. Entrapment risk assessed: ${yesNo(a.sideRailEntrapmentChecked)}. Not used as a restraint.`
        : "",
    ],
    ["Special treatments notes (k)", "", n("special_treatments")],
    ["Weight (l)", a.weightLbs ? `${a.weightLbs} lb` : "—", n("weight")],
    ["Leisure and interests (d)", "", n("leisure")],
  ];

  autoTable(doc, {
    startY: 30,
    head: [["Area (R432-270-3(3))", "Finding", "Narrative"]],
    body: rows,
    theme: "grid",
    styles: { fontSize: 8, cellPadding: 1.5, lineColor: 120, lineWidth: 0.15, textColor: 20, valign: "top" },
    headStyles: { fillColor: 235, textColor: 20, fontStyle: "bold" },
    columnStyles: { 0: { cellWidth: 52, fontStyle: "bold" }, 1: { cellWidth: 42 } },
    margin: { left, right: left },
  });

  const lastY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 200;
  let y = lastY + 8;
  if (y > 240) { doc.addPage(); y = 20; }
  doc.setFontSize(9);
  doc.setFont("helvetica", "bold");
  doc.text(a.criteria ? `[X] To the best of my knowledge this resident ${CRITERIA[a.criteria].toLowerCase()}.` : "[ ] Criteria statement not completed", left, y, { maxWidth: 184 });
  doc.setFont("helvetica", "normal");
  y += 10;
  const signer = a.signerName ? `${a.signerName}, ${a.signerCredential ? CREDENTIALS[a.signerCredential] : ""}` : "Not signed (draft)";
  doc.text(`Signature: ${signer}`, left, y);
  doc.text(`Date: ${a.signedAt ? format(new Date(a.signedAt), "MMM d, yyyy h:mm a") : "—"}`, 130, y);
  y += 6;
  doc.setFontSize(7.5);
  doc.setTextColor(100);
  doc.text(`Areas complete: ${STATE_AREAS.length - a.missing.filter((m) => m.startsWith("(")).length} of ${STATE_AREAS.length}. Electronically signed in The Abbington.`, left, y);
  doc.save(`state-assessment-${a.residentName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${a.assessmentDate}.pdf`);
}
