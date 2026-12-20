// Resident immunizations and TB screening: what a scan says, and what is current or missing.
import { v, type Infer } from "convex/values";
import { normalizeDate } from "./chartImportLogic.ts";

/** The filing target the reader picks for resident vaccine cards and TB results. */
export const VACCINE_TARGET = "vaccine:record";
export const MAX_DOSES_PER_SCAN = 40;

export const VACCINE_KINDS = [
  "flu", "covid", "pneumonia", "tb_skin", "tb_blood", "tb_xray", "shingles", "rsv", "tdap", "hep_b", "other",
] as const;
export type VaccineKind = (typeof VACCINE_KINDS)[number];

export const VACCINE_LABELS: Record<VaccineKind, string> = {
  flu: "Flu (influenza)",
  covid: "COVID-19",
  pneumonia: "Pneumonia (pneumococcal)",
  tb_skin: "TB skin test (PPD)",
  tb_blood: "TB blood test (IGRA)",
  tb_xray: "Chest x-ray for TB",
  shingles: "Shingles",
  rsv: "RSV",
  tdap: "Tdap / tetanus",
  hep_b: "Hepatitis B",
  other: "Other vaccine",
};

export const TB_KINDS: readonly VaccineKind[] = ["tb_skin", "tb_blood", "tb_xray"];
export const isTb = (k: VaccineKind) => TB_KINDS.includes(k);

export const vaccineKindValidator = v.union(...VACCINE_KINDS.map((k) => v.literal(k)));
export const tbResultValidator = v.union(v.literal("negative"), v.literal("positive"));

/** One dose or test as read from a scan, before staff confirm it. */
export const vaccineReadValidator = v.object({
  vaccine: vaccineKindValidator,
  date: v.optional(v.string()),
  result: v.optional(tbResultValidator),
  product: v.optional(v.string()),
  declined: v.optional(v.boolean()),
});
export type VaccineRead = Infer<typeof vaccineReadValidator>;

/** A confirmed dose, as saved. */
export const doseInputValidator = v.object({
  vaccine: vaccineKindValidator,
  date: v.string(),
  result: v.optional(tbResultValidator),
  product: v.optional(v.string()),
  declined: v.optional(v.boolean()),
});
export type DoseInput = Infer<typeof doseInputValidator>;

const EMPTY = new Set(["", "null", "none", "n/a", "na", "unknown", "-"]);

function text(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const t = value.replace(/\s+/g, " ").trim();
  return EMPTY.has(t.toLowerCase()) ? undefined : t.slice(0, max);
}

/** Cleans the reader's raw "vaccines" list: unknown kinds are dropped and repeated doses kept once. */
export function normalizeVaccines(raw: unknown): VaccineRead[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: VaccineRead[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const src = item as Record<string, unknown>;
    const vaccine = VACCINE_KINDS.find((k) => k === src.vaccine);
    if (!vaccine) continue;
    const date = normalizeDate(src.date);
    const key = `${vaccine}|${date ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const result = isTb(vaccine) && (src.result === "negative" || src.result === "positive") ? src.result : undefined;
    out.push({
      vaccine,
      ...(date ? { date } : {}),
      ...(result ? { result } : {}),
      ...(text(src.product, 80) ? { product: text(src.product, 80) } : {}),
      ...(src.declined === true ? { declined: true } : {}),
    });
    if (out.length >= MAX_DOSES_PER_SCAN) break;
  }
  return out;
}

/** The first thing wrong with a dose staff are about to save, or null. */
export function doseProblem(d: { vaccine: VaccineKind; date: string }, today: string): string | null {
  const label = VACCINE_LABELS[d.vaccine];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date) || !normalizeDate(d.date)) return `Enter the date for ${label}`;
  if (d.date > today) return `The ${label} date is in the future`;
  if (d.date < "1900-01-01") return `The ${label} date is too far in the past`;
  return null;
}

// ── What's current and what's missing ─────────────────────────────────────────

/** The four things every resident's record is checked for. */
export const TRACKED = ["flu", "covid", "pneumonia", "tb"] as const;
export type Tracked = (typeof TRACKED)[number];

export const TRACKED_LABELS: Record<Tracked, string> = {
  flu: "Flu",
  covid: "COVID-19",
  pneumonia: "Pneumonia",
  tb: "TB screening",
};

export type DoseLike = { vaccine: VaccineKind; date: string; result?: "negative" | "positive"; declined?: boolean };
export type TrackedStatus = "current" | "due" | "declined" | "positive";
export type StatusInfo = { status: TrackedStatus; last: DoseLike | null; detail: string };

const inGroup = (group: Tracked, k: VaccineKind) => (group === "tb" ? isTb(k) : k === group);

/** Flu seasons start August 1, so a September shot counts for the winter after it. */
export function fluSeasonStart(today: string): string {
  const [y, m] = today.split("-").map(Number);
  return `${m >= 8 ? y : y - 1}-08-01`;
}

function minusDays(day: string, days: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/**
 * Whether a resident is covered for one tracked vaccine or test.
 * Flu counts for the current season, COVID for a year, pneumonia once, and TB screening
 * once (a positive result needs follow-up).
 */
export function trackedStatus(group: Tracked, doses: DoseLike[], today: string): StatusInfo {
  const mine = doses.filter((d) => inGroup(group, d.vaccine)).sort((a, b) => b.date.localeCompare(a.date));
  const given = mine.filter((d) => !d.declined);
  const declined = mine.find((d) => d.declined) ?? null;
  const since = group === "flu" ? fluSeasonStart(today) : group === "covid" ? minusDays(today, 365) : "0000-01-01";
  const last = given[0] ?? null;

  if (group === "tb" && last?.result === "positive") return { status: "positive", last, detail: "Positive result, needs follow-up" };
  if (last && last.date >= since) {
    const detail = group === "flu" ? "This season" : group === "covid" ? "Within the last year" : "On file";
    return { status: "current", last, detail };
  }
  if (declined && declined.date >= since && (!last || declined.date >= last.date)) return { status: "declined", last: declined, detail: "Declined" };
  const detail = !last ? "None on file" : group === "flu" ? "Not yet this season" : "Over a year ago";
  return { status: "due", last, detail };
}

export const statusesFor = (doses: DoseLike[], today: string) =>
  Object.fromEntries(TRACKED.map((g) => [g, trackedStatus(g, doses, today)])) as Record<Tracked, StatusInfo>;
