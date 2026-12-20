import { v } from "convex/values";

// Rules for lab orders and results. Shared by the backend and the screens.

export const RESULT_FLAGS = ["normal", "low", "high", "abnormal", "critical"] as const;
export type ResultFlag = (typeof RESULT_FLAGS)[number];
export const resultFlagValidator = v.union(...RESULT_FLAGS.map((f) => v.literal(f)));

export const FLAG_LABELS: Record<ResultFlag, string> = {
  normal: "Normal", low: "Low", high: "High", abnormal: "Abnormal", critical: "Critical",
};

export const labStatusValidator = v.union(v.literal("pending"), v.literal("resulted"), v.literal("cancelled"));
export type LabStatus = "pending" | "resulted" | "cancelled";

export const LIMITS = {
  testName: 80, labName: 80, orderedBy: 80, notes: 500, summary: 1000, reviewNote: 500, cancelReason: 200,
  componentName: 60, value: 40, unit: 20, components: 30,
} as const;

/** Days before the due date that a pending lab shows as "due soon". */
export const DUE_SOON_DAYS = 3;

/** One line of a result as typed in. No flag means work it out from the range. */
export const componentInputValidator = v.object({
  name: v.string(),
  value: v.string(),
  unit: v.optional(v.string()),
  low: v.optional(v.number()),
  high: v.optional(v.number()),
  flag: v.optional(resultFlagValidator),
});
export type ComponentInput = { name: string; value: string; unit?: string; low?: number; high?: number; flag?: ResultFlag };

export const componentValidator = v.object({
  name: v.string(),
  value: v.string(),
  unit: v.optional(v.string()),
  low: v.optional(v.number()),
  high: v.optional(v.number()),
  flag: resultFlagValidator,
});
export type LabComponent = { name: string; value: string; unit?: string; low?: number; high?: number; flag: ResultFlag };

/**
 * Common tests with their usual parts. Ranges are left out on purpose: every lab prints
 * its own, and the nurse copies the range from the report.
 */
export const LAB_PRESETS: { name: string; components: { name: string; unit?: string }[] }[] = [
  { name: "CBC", components: [
    { name: "WBC", unit: "K/uL" }, { name: "Hemoglobin", unit: "g/dL" }, { name: "Hematocrit", unit: "%" }, { name: "Platelets", unit: "K/uL" },
  ] },
  { name: "BMP", components: [
    { name: "Sodium", unit: "mmol/L" }, { name: "Potassium", unit: "mmol/L" }, { name: "Chloride", unit: "mmol/L" }, { name: "CO2", unit: "mmol/L" },
    { name: "BUN", unit: "mg/dL" }, { name: "Creatinine", unit: "mg/dL" }, { name: "Glucose", unit: "mg/dL" }, { name: "Calcium", unit: "mg/dL" },
  ] },
  { name: "CMP", components: [
    { name: "Sodium", unit: "mmol/L" }, { name: "Potassium", unit: "mmol/L" }, { name: "BUN", unit: "mg/dL" }, { name: "Creatinine", unit: "mg/dL" },
    { name: "Glucose", unit: "mg/dL" }, { name: "Calcium", unit: "mg/dL" }, { name: "Albumin", unit: "g/dL" }, { name: "ALT", unit: "U/L" }, { name: "AST", unit: "U/L" },
  ] },
  { name: "Hemoglobin A1C", components: [{ name: "A1C", unit: "%" }] },
  { name: "Lipid panel", components: [
    { name: "Total cholesterol", unit: "mg/dL" }, { name: "LDL", unit: "mg/dL" }, { name: "HDL", unit: "mg/dL" }, { name: "Triglycerides", unit: "mg/dL" },
  ] },
  { name: "TSH", components: [{ name: "TSH", unit: "mIU/L" }] },
  { name: "PT/INR", components: [{ name: "INR" }, { name: "PT", unit: "sec" }] },
  { name: "Urinalysis", components: [{ name: "Leukocytes" }, { name: "Nitrite" }, { name: "Protein" }, { name: "Blood" }] },
  { name: "Urine culture", components: [{ name: "Culture" }] },
  { name: "Vitamin D", components: [{ name: "25-OH Vitamin D", unit: "ng/mL" }] },
  { name: "Vitamin B12", components: [{ name: "B12", unit: "pg/mL" }] },
  { name: "Drug level", components: [{ name: "Level" }] },
];

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const isDay = (s: string) => DAY.test(s) && !Number.isNaN(new Date(`${s}T12:00:00Z`).getTime());

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The number in a result such as "4.2", "1,250" or "<0.5", or null for words like "Negative". */
export function numericValue(value: string): number | null {
  const cleaned = value.trim().replace(/,/g, "").replace(/^[<>]=?\s*/, "");
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  return Number(cleaned);
}

/** Low or high against the lab's range. Anything that can't be compared counts as normal unless staff say otherwise. */
export function autoFlag(value: string, low: number | undefined, high: number | undefined): ResultFlag {
  const n = numericValue(value);
  if (n === null) return "normal";
  if (low !== undefined && n < low) return "low";
  if (high !== undefined && n > high) return "high";
  return "normal";
}

export const isAbnormalFlag = (f: ResultFlag) => f !== "normal";

/** Checks typed-in result lines and works out each flag. */
export function resolveComponents(inputs: ComponentInput[]): { problem: string } | { components: LabComponent[] } {
  if (inputs.length === 0) return { problem: "Add at least one result" };
  if (inputs.length > LIMITS.components) return { problem: `Up to ${LIMITS.components} result lines` };
  const components: LabComponent[] = [];
  for (const c of inputs) {
    const name = c.name.trim();
    const value = c.value.trim();
    if (!name) return { problem: "Every result line needs a name" };
    if (!value) return { problem: `Enter a value for ${name}` };
    if (name.length > LIMITS.componentName || value.length > LIMITS.value || (c.unit?.length ?? 0) > LIMITS.unit) {
      return { problem: `${name} is too long` };
    }
    if (c.low !== undefined && c.high !== undefined && c.low > c.high) return { problem: `${name}: the low end of the range is above the high end` };
    if ([c.low, c.high].some((x) => x !== undefined && !Number.isFinite(x))) return { problem: `${name}: the range must be numbers` };
    components.push({
      name, value, unit: c.unit?.trim() || undefined, low: c.low, high: c.high,
      flag: c.flag ?? autoFlag(value, c.low, c.high),
    });
  }
  return { components };
}

/** Problems with a new lab order, or null when it's fine. */
export function validateOrder(o: { testName: string; orderedOn: string; dueOn: string; today: string }): string | null {
  if (!o.testName.trim()) return "Enter the test name";
  if (o.testName.trim().length > LIMITS.testName) return "The test name is too long";
  if (!isDay(o.orderedOn) || !isDay(o.dueOn) || !isDay(o.today)) return "Enter valid dates";
  if (o.orderedOn > addDays(o.today, 1)) return "The order date can't be in the future";
  if (o.dueOn < o.orderedOn) return "The due date must be on or after the order date";
  if (o.dueOn > addDays(o.today, 730)) return "The due date must be within two years";
  return null;
}

export function validateResultDay(resultedOn: string, orderedOn: string, today: string): string | null {
  if (!isDay(resultedOn)) return "Enter a valid result date";
  if (resultedOn > addDays(today, 1)) return "The result date can't be in the future";
  if (resultedOn < orderedOn) return "The result date can't be before the order date";
  return null;
}

export type LabState = "overdue" | "due_soon" | "pending" | "needs_review" | "reviewed" | "normal" | "cancelled";

/** Where a lab stands today, for badges and sorting. */
export function labState(
  lab: { status: LabStatus; dueOn: string; abnormal?: boolean; reviewedAt?: string | null },
  today: string,
): LabState {
  if (lab.status === "cancelled") return "cancelled";
  if (lab.status === "resulted") {
    if (!lab.abnormal) return "normal";
    return lab.reviewedAt ? "reviewed" : "needs_review";
  }
  if (lab.dueOn < today) return "overdue";
  if (lab.dueOn <= addDays(today, DUE_SOON_DAYS)) return "due_soon";
  return "pending";
}

export const STATE_LABELS: Record<LabState, string> = {
  overdue: "Overdue", due_soon: "Due soon", pending: "Pending", needs_review: "Needs review",
  reviewed: "Abnormal · reviewed", normal: "Normal", cancelled: "Cancelled",
};

/** Short line naming the out-of-range parts, e.g. "Potassium high, Hemoglobin low". */
export function abnormalSummary(components: LabComponent[]): string {
  return components
    .filter((c) => isAbnormalFlag(c.flag))
    .map((c) => `${c.name} ${FLAG_LABELS[c.flag].toLowerCase()}`)
    .join(", ");
}
