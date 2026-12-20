import { v } from "convex/values";

// Medication destruction (discontinued, expired, refused, contaminated) witnessed by a second
// person, plus sharps / regulated medical waste pickups, plus the monthly two-person audit.

export const DESTRUCTION_REASONS = [
  { key: "discontinued", label: "Discontinued order" },
  { key: "expired", label: "Expired" },
  { key: "refused", label: "Refused / dropped / contaminated dose" },
  { key: "deceased", label: "Resident passed away" },
  { key: "discharged", label: "Left behind after discharge" },
  { key: "other", label: "Other" },
] as const;
export type DestructionReason = (typeof DESTRUCTION_REASONS)[number]["key"];
export const reasonValidator = v.union(...DESTRUCTION_REASONS.map((r) => v.literal(r.key)));

export const METHODS = [
  { key: "drug_disposal_kit", label: "Drug disposal kit (e.g. Rx Destroyer)" },
  { key: "pharmacy_take_back", label: "Returned to pharmacy take-back" },
  { key: "reverse_distributor", label: "Reverse distributor" },
  { key: "sharps_container", label: "Sharps container" },
  { key: "other", label: "Other" },
] as const;
export type DestructionMethod = (typeof METHODS)[number]["key"];
export const methodValidator = v.union(...METHODS.map((m) => v.literal(m.key)));

export const WASTE_KINDS = [
  { key: "sharps", label: "Sharps containers" },
  { key: "regulated_medical", label: "Regulated medical waste (red bag)" },
  { key: "pharmaceutical", label: "Pharmaceutical waste bin" },
] as const;
export type WasteKind = (typeof WASTE_KINDS)[number]["key"];
export const wasteKindValidator = v.union(...WASTE_KINDS.map((w) => v.literal(w.key)));

export const labelOf = <K extends string>(list: readonly { key: K; label: string }[], key: K) => list.find((x) => x.key === key)?.label ?? key;

/** Destruction records are kept this long (the strictest state rule we follow). */
export const RECORD_YEARS = 3;

export type DestructionInput = {
  medName: string; quantity: string; witnessName: string; destroyedByName: string; isControlled: boolean; witnessIsLicensed: boolean;
};

/** What a destruction entry still needs, or [] when complete. */
export function destructionMissing(d: DestructionInput): string[] {
  const missing: string[] = [];
  if (!d.medName.trim()) missing.push("Medication");
  if (!d.quantity.trim()) missing.push("Quantity");
  if (!d.witnessName.trim()) missing.push("Witness");
  if (d.witnessName.trim() && d.witnessName.trim().toLowerCase() === d.destroyedByName.trim().toLowerCase()) missing.push("A different witness");
  // Controlled substances: the second person must be a nurse or pharmacist
  if (d.isControlled && !d.witnessIsLicensed) missing.push("Licensed witness for a controlled substance");
  return missing;
}

/** Two witness signatures for every destruction (Phase 2): the second must be a third, different person. */
export function secondWitnessMissing(d: { secondWitnessName?: string; witnessName: string; destroyedByName: string }): string[] {
  const second = d.secondWitnessName?.trim().toLowerCase() ?? "";
  if (!second) return ["Second witness"];
  if (second === d.witnessName.trim().toLowerCase() || second === d.destroyedByName.trim().toLowerCase()) return ["A different second witness"];
  return [];
}

/** "YYYY-MM" of a calendar day. */
export const monthOf = (date: string) => date.slice(0, 7);

/** Months from `from` through `to` (inclusive), newest first. */
export function monthsBack(to: string, count: number): string[] {
  const [y, m] = to.split("-").map(Number);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    return d.toISOString().slice(0, 7);
  });
}
