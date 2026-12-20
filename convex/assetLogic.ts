import { v } from "convex/values";

// Asset register: equipment tagged with a QR label that opens /assets/:id on any phone.

export const ASSET_CATEGORIES = [
  "hvac", "kitchen", "laundry", "plumbing", "electrical", "fire_safety", "medical", "furniture", "it", "vehicle", "grounds", "other",
] as const;
export type AssetCategory = (typeof ASSET_CATEGORIES)[number];
export const assetCategoryValidator = v.union(...ASSET_CATEGORIES.map((c) => v.literal(c)));
export const CATEGORY_LABELS: Record<AssetCategory, string> = {
  hvac: "HVAC", kitchen: "Kitchen", laundry: "Laundry", plumbing: "Plumbing", electrical: "Electrical",
  fire_safety: "Fire & safety", medical: "Medical equipment", furniture: "Furniture", it: "IT & phones",
  vehicle: "Vehicle", grounds: "Grounds", other: "Other",
};

export const ASSET_STATUSES = ["in_service", "needs_repair", "out_of_service", "retired"] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];
export const assetStatusValidator = v.union(...ASSET_STATUSES.map((s) => v.literal(s)));
export const STATUS_LABELS: Record<AssetStatus, string> = {
  in_service: "In service", needs_repair: "Needs repair", out_of_service: "Out of service", retired: "Retired",
};

export const EVENT_KINDS = ["repair", "inspection", "service", "note", "status"] as const;
export const eventKindValidator = v.union(...EVENT_KINDS.map((k) => v.literal(k)));
export type AssetEventKind = (typeof EVENT_KINDS)[number];
export const EVENT_LABELS: Record<AssetEventKind, string> = {
  repair: "Repair", inspection: "Inspection", service: "Service", note: "Note", status: "Status change",
};

export const MAX_NAME = 120;
export const MAX_TEXT = 1000;
export const WARRANTY_SOON_DAYS = 60;

/** "AST-0042" from the community's running number. */
export const tagCode = (n: number) => `AST-${String(n).padStart(4, "0")}`;

export type WarrantyState = "none" | "active" | "expiring" | "expired";

export function warrantyState(warrantyEnds: string | undefined, today: string): WarrantyState {
  if (!warrantyEnds) return "none";
  if (warrantyEnds < today) return "expired";
  const soon = new Date(Date.parse(`${today}T00:00:00Z`) + WARRANTY_SOON_DAYS * 86_400_000).toISOString().slice(0, 10);
  return warrantyEnds <= soon ? "expiring" : "active";
}

const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

export type AssetFields = {
  name: string;
  purchaseDate?: string;
  warrantyEnds?: string;
  costCents?: number;
};

/** Problems with an asset's fields before saving, or null. */
export function checkAsset(a: AssetFields): string | null {
  if (!a.name.trim()) return "Name the asset, e.g. \"Walk-in freezer\"";
  if (a.name.trim().length > MAX_NAME) return "Name is too long";
  for (const [label, d] of [["Purchase date", a.purchaseDate], ["Warranty end", a.warrantyEnds]] as const) {
    if (d && !isDay(d)) return `${label} isn't a valid date`;
  }
  if (a.purchaseDate && a.warrantyEnds && a.warrantyEnds < a.purchaseDate) return "Warranty can't end before the purchase date";
  if (a.costCents !== undefined && (!Number.isInteger(a.costCents) || a.costCents < 0 || a.costCents > 100_000_000)) return "Enter a valid cost";
  return null;
}
