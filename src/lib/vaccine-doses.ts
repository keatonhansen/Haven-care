import { isTb, type VaccineKind } from "@/convex/residentVaccineLogic.ts";

export type DoseLine = { vaccine: VaccineKind; date: string; result: "negative" | "positive" | "none"; product: string; declined: boolean };

export const blankDose = (vaccine: VaccineKind = "flu", date = ""): DoseLine => ({ vaccine, date, result: "none", product: "", declined: false });

/** Turns edited lines into what the backend saves. */
export const toDoseInput = (l: DoseLine) => ({
  vaccine: l.vaccine,
  date: l.date,
  result: isTb(l.vaccine) && !l.declined && l.result !== "none" ? l.result : undefined,
  product: l.product.trim() || undefined,
  declined: l.declined || undefined,
});
