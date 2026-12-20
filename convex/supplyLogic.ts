// Pure supply inventory rules (shared by backend and UI, unit tested)

export const SUPPLY_CATEGORIES = {
  incontinence: "Incontinence",
  medical: "Medical",
  housekeeping: "Housekeeping",
  kitchen: "Kitchen",
  other: "Other",
} as const;
export type SupplyCategory = keyof typeof SUPPLY_CATEGORIES;

export type StockStatus = "out" | "low" | "ok";

/** Out at zero, low once stock drops below par. */
export function stockStatus(onHand: number, parLevel: number): StockStatus {
  if (onHand <= 0) return "out";
  if (onHand < parLevel) return "low";
  return "ok";
}

/**
 * How many to order to get back to par. Vendors ship in packs, so round
 * up to whole packs when a pack size is set.
 */
export function suggestedOrder(onHand: number, parLevel: number, packSize?: number): number {
  const short = Math.max(parLevel - Math.max(onHand, 0), 0);
  if (short === 0) return 0;
  if (!packSize || packSize <= 1) return short;
  return Math.ceil(short / packSize) * packSize;
}

/** Whole, non-negative quantities only; returns null for anything else. */
export function parseQuantity(raw: string): number | null {
  const t = raw.trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return Number.isSafeInteger(n) ? n : null;
}

/** Starter list so a new community isn't faced with an empty screen. */
export const STARTER_ITEMS: { name: string; category: SupplyCategory; unit: string; parLevel: number; packSize?: number }[] = [
  { name: "Briefs - Medium", category: "incontinence", unit: "pack", parLevel: 20, packSize: 4 },
  { name: "Briefs - Large", category: "incontinence", unit: "pack", parLevel: 20, packSize: 4 },
  { name: "Briefs - XL", category: "incontinence", unit: "pack", parLevel: 12, packSize: 4 },
  { name: "Underpads (chux)", category: "incontinence", unit: "pack", parLevel: 10, packSize: 4 },
  { name: "Disposable wipes", category: "incontinence", unit: "pack", parLevel: 30, packSize: 12 },
  { name: "Barrier cream", category: "incontinence", unit: "tube", parLevel: 12 },
  { name: "Nitrile gloves - M", category: "medical", unit: "box", parLevel: 20, packSize: 10 },
  { name: "Nitrile gloves - L", category: "medical", unit: "box", parLevel: 20, packSize: 10 },
  { name: "Glucose test strips", category: "medical", unit: "box", parLevel: 10 },
  { name: "Lancets", category: "medical", unit: "box", parLevel: 6 },
  { name: "Medication cups", category: "medical", unit: "sleeve", parLevel: 10 },
  { name: "Gauze pads 4x4", category: "medical", unit: "box", parLevel: 6 },
  { name: "Toilet paper", category: "housekeeping", unit: "case", parLevel: 6 },
  { name: "Paper towels", category: "housekeeping", unit: "case", parLevel: 4 },
  { name: "Trash bags - 13 gal", category: "housekeeping", unit: "case", parLevel: 4 },
  { name: "Disinfectant", category: "housekeeping", unit: "gallon", parLevel: 8, packSize: 4 },
  { name: "Laundry detergent", category: "housekeeping", unit: "jug", parLevel: 6 },
  { name: "Thickener (nectar)", category: "kitchen", unit: "canister", parLevel: 6 },
  { name: "Nutrition shakes", category: "kitchen", unit: "case", parLevel: 8 },
  { name: "Disposable cups", category: "kitchen", unit: "sleeve", parLevel: 10 },
  { name: "Napkins", category: "kitchen", unit: "case", parLevel: 3 },
];
