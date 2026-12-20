// Pure rules for resident ancillary charges (extras billed on top of rent and care).
// Money is stored in whole cents so totals never drift from floating point.
import { v } from "convex/values";

export const CHARGE_CATEGORIES = {
  transportation: "Transportation",
  dining: "Dining",
  maintenance: "Maintenance",
  supplies: "Personal care supplies",
  room: "Room and keys",
  fees: "One-time fees",
  other: "Other",
} as const;
/** Categories only the billing office may post (move-in fee, pet fee...). */
export const BILLING_ONLY_CATEGORIES = new Set<ChargeCategory>(["fees"]);
export type ChargeCategory = keyof typeof CHARGE_CATEGORIES;
export const CATEGORY_KEYS = Object.keys(CHARGE_CATEGORIES) as ChargeCategory[];

/** Who manages prices, voids charges and builds invoices. */
export const BILLING_ROLES = new Set(["corporate", "admin", "billing"]);
/** Staff who can post a charge to a resident. Sales and marketing don't provide services. */
export const POSTING_ROLES = new Set([
  "corporate", "admin", "billing", "nursing", "clinical", "med_tech", "cna", "front_desk",
  "dining", "maintenance", "housekeeper", "driver", "activities", "scheduling",
]);

export const MAX_QUANTITY = 1000;
export const MAX_PRICE_CENTS = 1_000_000; // $10,000 per unit is plenty for any extra

export type DefaultItem = { name: string; category: ChargeCategory; priceCents: number; unit: string };

/** Starter price list. Prices are placeholders for each community to adjust. */
export const DEFAULT_ITEMS: DefaultItem[] = [
  { name: "Local transportation", category: "transportation", priceCents: 2500, unit: "trip" },
  { name: "Medical appointment transport", category: "transportation", priceCents: 3500, unit: "trip" },
  { name: "Transportation mileage", category: "transportation", priceCents: 150, unit: "mile" },
  { name: "Guest meal", category: "dining", priceCents: 1200, unit: "meal" },
  { name: "Meal tray delivery", category: "dining", priceCents: 500, unit: "tray" },
  { name: "Extra meal", category: "dining", priceCents: 1000, unit: "meal" },
  { name: "Maintenance labor", category: "maintenance", priceCents: 4000, unit: "hour" },
  { name: "TV mount installation", category: "maintenance", priceCents: 7500, unit: "each" },
  { name: "Picture or shelf hanging", category: "maintenance", priceCents: 1500, unit: "each" },
  { name: "Briefs", category: "supplies", priceCents: 2000, unit: "pack" },
  { name: "Wipes", category: "supplies", priceCents: 800, unit: "pack" },
  { name: "Chux / underpads", category: "supplies", priceCents: 1800, unit: "pack" },
  { name: "TV remote replacement", category: "room", priceCents: 2500, unit: "each" },
  { name: "Replacement room key", category: "room", priceCents: 2500, unit: "each" },
  { name: "Replacement key fob", category: "room", priceCents: 3500, unit: "each" },
  { name: "Move-in fee", category: "fees", priceCents: 250000, unit: "one-time" },
  { name: "Pet fee", category: "fees", priceCents: 150000, unit: "one-time" },
  { name: "Pendant fee", category: "fees", priceCents: 25000, unit: "one-time" },
  { name: "Power wheelchair fee", category: "fees", priceCents: 150000, unit: "one-time" },
];

// ── Monthly rate card (rent, care levels, add-ons) ───────────────────────────

export const RATE_GROUPS = {
  apartment: "Independent / assisted apartments",
  memory_care: "Memory care",
  care_level: "Care level",
  medication: "Medication management",
  incontinence: "Incontinence care",
  addon: "Monthly add-ons",
} as const;
export type RateGroup = keyof typeof RATE_GROUPS;
export const RATE_GROUP_KEYS = Object.keys(RATE_GROUPS) as RateGroup[];
export const rateGroupValidator = v.union(
  v.literal("apartment"), v.literal("memory_care"), v.literal("care_level"),
  v.literal("medication"), v.literal("incontinence"), v.literal("addon"),
);

/** maxCents above minCents is a range; isStartingAt means "starting at" with no cap. */
export type RateCardRow = { group: RateGroup; name: string; minCents: number; maxCents?: number; isStartingAt?: boolean; note?: string };

const d = (dollars: number) => dollars * 100;
/** The Abbington St. George 2026 rate sheet. */
export const DEFAULT_RATE_CARD: RateCardRow[] = [
  { group: "apartment", name: "Studio", minCents: d(4100), maxCents: d(4400), note: "Depends on location and square footage" },
  { group: "apartment", name: "One bedroom", minCents: d(4700), maxCents: d(5100), note: "Depends on location and square footage" },
  { group: "apartment", name: "Two bedroom", minCents: d(5800), maxCents: d(5900), note: "Depends on location and square footage" },
  { group: "memory_care", name: "Memory care private studio", minCents: d(6500), isStartingAt: true, note: "Includes cares, med management and personal laundry" },
  { group: "care_level", name: "Independent care", minCents: d(200) },
  { group: "care_level", name: "Care level one", minCents: d(700) },
  { group: "care_level", name: "Care level two", minCents: d(1350) },
  { group: "care_level", name: "Care level three", minCents: d(2000) },
  { group: "care_level", name: "Care level four", minCents: d(2700) },
  { group: "medication", name: "Med management level one", minCents: d(450) },
  { group: "medication", name: "Med management level two", minCents: d(700) },
  { group: "medication", name: "Med management level three", minCents: d(1000) },
  { group: "medication", name: "Med management level four", minCents: d(1300) },
  { group: "incontinence", name: "Incontinence level one", minCents: d(450) },
  { group: "incontinence", name: "Incontinence level two", minCents: d(900) },
  { group: "incontinence", name: "Incontinence level three", minCents: d(1350) },
  { group: "addon", name: "Second occupant", minCents: d(1500) },
  { group: "addon", name: "Personal laundry", minCents: d(200) },
  { group: "addon", name: "Telephone", minCents: d(40) },
  { group: "addon", name: "Covered parking", minCents: d(200) },
];

/** "$4,100" for whole dollars, "$12.50" otherwise. */
export function formatMoneyShort(cents: number): string {
  const whole = cents % 100 === 0;
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
}

export function rateLabel(row: Pick<RateCardRow, "minCents" | "maxCents" | "isStartingAt">): string {
  if (row.isStartingAt) return `from ${formatMoneyShort(row.minCents)}`;
  if (row.maxCents !== undefined && row.maxCents > row.minCents) return `${formatMoneyShort(row.minCents)} – ${formatMoneyShort(row.maxCents)}`;
  return formatMoneyShort(row.minCents);
}

/** Sum the list prices of the chosen rate card rows (by name), ignoring unknown names. */
export function sumRates(rows: Pick<RateCardRow, "name" | "minCents">[], names: (string | undefined)[]): number {
  const wanted = new Set(names.filter((n): n is string => !!n));
  return rows.filter((r) => wanted.has(r.name)).reduce((s, r) => s + r.minCents, 0);
}

/** "12", "$12.50", "1,200.5" → cents. Returns undefined for anything that isn't a non-negative amount. */
export function parsePriceCents(input: string): number | undefined {
  const s = input.trim().replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return undefined;
  const cents = Math.round(Number(s) * 100);
  return cents <= MAX_PRICE_CENTS ? cents : undefined;
}

/** Quantities allow up to two decimals (miles, hours). */
export function isValidQuantity(q: number): boolean {
  return Number.isFinite(q) && q > 0 && q <= MAX_QUANTITY && Math.abs(q * 100 - Math.round(q * 100)) < 1e-9;
}

export function isValidPriceCents(c: number): boolean {
  return Number.isInteger(c) && c >= 0 && c <= MAX_PRICE_CENTS;
}

export function lineAmountCents(quantity: number, unitPriceCents: number): number {
  return Math.round(quantity * unitPriceCents);
}

export function sumCents(rows: { amountCents: number }[]): number {
  return rows.reduce((s, r) => s + r.amountCents, 0);
}

/** Validator for a charge category; shared by the schema and the functions. */
export const chargeCategoryValidator = v.union(
  v.literal("transportation"), v.literal("dining"), v.literal("maintenance"),
  v.literal("supplies"), v.literal("room"), v.literal("fees"), v.literal("other"),
);

export function formatCents(cents: number): string {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

/** Unbilled charges an invoice for this period should pick up: anything dated on or before the period end. */
export function chargesForPeriod<T extends { serviceDate: string; status: string }>(charges: T[], periodEnd: string): T[] {
  return charges.filter((c) => c.status === "unbilled" && c.serviceDate <= periodEnd);
}

export function isDay(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

// ── Suggested charges from completed services ────────────────────────────────

export const SUGGESTION_SOURCES = {
  ride: "Ride",
  meal_tray: "Meal tray",
  guest_meal: "Guest meal",
  work_order: "Work order",
} as const;
export type SuggestionSource = keyof typeof SUGGESTION_SOURCES;
export const suggestionSourceValidator = v.union(
  v.literal("ride"), v.literal("meal_tray"), v.literal("guest_meal"), v.literal("work_order"),
);

// The communities are in Utah; servers run in UTC, so pin service days to Mountain time
const COMMUNITY_TIME_ZONE = "America/Denver";
/** Local calendar day (YYYY-MM-DD) for an instant, in the community's time zone. */
export function communityDay(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-CA", { timeZone: COMMUNITY_TIME_ZONE });
  } catch {
    return iso.slice(0, 10); // runtime without time zone data: fall back to the UTC day
  }
}

/** Which price list item a completed ride bills as. */
export function rideItemName(purpose: string): string {
  return purpose === "medical" ? "Medical appointment transport" : "Local transportation";
}

/** Which price list item a billable work order bills as. */
export function workOrderItemName(orderType: string): string {
  return orderType === "tv_mount" ? "TV mount installation" : "Maintenance labor";
}

/** Guest meal count from a form value: whole numbers 0–20. */
export function parseGuestMeals(input: string): number | undefined {
  if (!input.trim()) return 0;
  const n = Number(input);
  return Number.isInteger(n) && n >= 0 && n <= 20 ? n : undefined;
}
