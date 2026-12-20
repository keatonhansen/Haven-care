/**
 * Loads the PDF library only when someone prints, so it never slows page loads.
 * The download is cached by the browser after the first print.
 */
export async function loadPdf() {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  return { jsPDF, autoTable };
}

export type AutoTable = Awaited<ReturnType<typeof loadPdf>>["autoTable"];

/** Runs a PDF export from a button click and tells the user if it fails (e.g. offline). */
export function runPdf(task: () => Promise<void>) {
  void task().catch(() => {
    void import("sonner").then(({ toast }) => toast.error("Couldn't create the PDF. Check your connection and try again."));
  });
}
