import { jsPDF } from "jspdf";

// Long edge in pixels. Keeps text readable and a page around 300–500 KB.
const MAX_EDGE = 2000;
const LETTER = { w: 612, h: 792 }; // points
const MARGIN = 18;

function loadImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Couldn't read that image"));
    };
    img.src = url;
  });
}

function toJpeg(img: HTMLImageElement): { data: string; w: number; h: number } {
  const scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * scale);
  const h = Math.round(img.naturalHeight * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Couldn't prepare the scan");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return { data: canvas.toDataURL("image/jpeg", 0.85), w, h };
}

/** Combines photographed pages into one letter-size PDF, one photo per page. */
export async function pagesToPdf(pages: Blob[], fileName: string): Promise<File> {
  if (pages.length === 0) throw new Error("Take at least one photo");
  const pdf = new jsPDF({ unit: "pt", format: "letter" });
  for (let i = 0; i < pages.length; i++) {
    const { data, w, h } = toJpeg(await loadImage(pages[i]));
    if (i > 0) pdf.addPage("letter");
    const fit = Math.min((LETTER.w - MARGIN * 2) / w, (LETTER.h - MARGIN * 2) / h);
    const dw = w * fit;
    const dh = h * fit;
    pdf.addImage(data, "JPEG", (LETTER.w - dw) / 2, (LETTER.h - dh) / 2, dw, dh);
  }
  return new File([pdf.output("blob")], fileName, { type: "application/pdf" });
}

/** "Scan 2026-11-10 2.14 PM.pdf" style name in the user's local time. */
export function scanFileName(label?: string): string {
  const now = new Date();
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const time = now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(":", ".");
  const base = (label ?? "Scan").replace(/[\\/:*?"<>|]/g, "").trim() || "Scan";
  return `${base} ${day} ${time}.pdf`;
}

export const ACCEPTED_FILES = ".pdf,.jpg,.jpeg,.png,.heic,.webp";
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
