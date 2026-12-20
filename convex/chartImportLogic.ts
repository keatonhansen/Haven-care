import { v, type Infer } from "convex/values";

/** Chart fields a received document can fill in. All of them live directly on the resident (`leads`) record. */
export const PROFILE_FIELDS = [
  { key: "dateOfBirth", label: "Date of birth", group: "Resident" },
  { key: "phone", label: "Phone", group: "Resident" },
  { key: "address", label: "Address", group: "Resident" },
  { key: "diagnoses", label: "Diagnoses", group: "Medical", long: true },
  { key: "allergies", label: "Allergies", group: "Medical" },
  { key: "primaryPhysician", label: "Primary physician", group: "Medical" },
  { key: "hospitalPreference", label: "Preferred hospital", group: "Medical" },
  { key: "advanceDirective", label: "Code status", group: "Code status" },
  { key: "advanceDirectiveNotes", label: "Code status notes", group: "Code status" },
  { key: "homeHealthAgency", label: "Home health", group: "Care agencies" },
  { key: "hospiceAgency", label: "Hospice", group: "Care agencies" },
  { key: "poaName", label: "POA name", group: "POA and responsible party" },
  { key: "poaRelationship", label: "POA relationship", group: "POA and responsible party" },
  { key: "poaPhone", label: "POA phone", group: "POA and responsible party" },
  { key: "poaEmail", label: "POA email", group: "POA and responsible party" },
  { key: "responsiblePartyName", label: "Responsible party", group: "POA and responsible party" },
  { key: "responsiblePartyRelationship", label: "Responsible party relationship", group: "POA and responsible party" },
  { key: "responsiblePartyPhone", label: "Responsible party phone", group: "POA and responsible party" },
  { key: "medicareNumber", label: "Medicare number", group: "Insurance" },
  { key: "medicaidNumber", label: "Medicaid number", group: "Insurance" },
  { key: "insurancePrimary", label: "Primary insurance", group: "Insurance" },
  { key: "insurancePrimaryId", label: "Primary member ID", group: "Insurance" },
  { key: "insuranceSecondary", label: "Secondary insurance", group: "Insurance" },
  { key: "insuranceSecondaryId", label: "Secondary member ID", group: "Insurance" },
] as const;

export type ProfileKey = (typeof PROFILE_FIELDS)[number]["key"];
export const PROFILE_KEYS: readonly ProfileKey[] = PROFILE_FIELDS.map((f) => f.key);

export const DIRECTIVES = {
  full_code: "Full code",
  dnr: "DNR",
  dni: "DNI",
  dnr_dni: "DNR / DNI",
  comfort_care: "Comfort care only",
} as const;
export type Directive = keyof typeof DIRECTIVES;

/** Largest file sent for reading; the AI gateway caps requests at 8 MiB after base64. */
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
export const IMPORT_MIME_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
/** Reading normally takes under a minute; past this the job is treated as failed. */
export const STALE_MS = 10 * 60 * 1000;

export const extractedMedValidator = v.object({
  name: v.string(),
  dose: v.optional(v.string()),
  route: v.optional(v.string()),
  frequency: v.optional(v.string()),
  instructions: v.optional(v.string()),
  prescriber: v.optional(v.string()),
});
export const extractedVitalValidator = v.object({
  date: v.optional(v.string()),
  weight: v.optional(v.number()),
  systolic: v.optional(v.number()),
  diastolic: v.optional(v.number()),
  pulse: v.optional(v.number()),
  oxygenSat: v.optional(v.number()),
  glucose: v.optional(v.number()),
  temperature: v.optional(v.number()),
});
export const extractionValidator = v.object({
  documentKind: v.optional(v.string()),
  documentDate: v.optional(v.string()),
  residentName: v.optional(v.string()),
  profile: v.record(v.string(), v.string()),
  medications: v.array(extractedMedValidator),
  hasPhysicianSignature: v.boolean(),
  vitals: v.array(extractedVitalValidator),
  clinicalSummary: v.optional(v.string()),
});
export type Extraction = Infer<typeof extractionValidator>;

const EMPTY = new Set(["", "null", "none", "n/a", "na", "unknown", "not provided", "not listed", "-"]);

function cleanText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const t = value.replace(/\s+/g, " ").trim();
  return EMPTY.has(t.toLowerCase()) ? undefined : t;
}

/** Accepts YYYY-MM-DD, MM/DD/YYYY or M-D-YY and returns YYYY-MM-DD, or undefined when it isn't a real date. */
export function normalizeDate(value: unknown): string | undefined {
  const t = cleanText(value);
  if (!t) return undefined;
  let y: number, m: number, d: number;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
  const us = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/.exec(t);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (us) {
    [m, d, y] = [Number(us[1]), Number(us[2]), Number(us[3])];
    // Two-digit years on resident paperwork are birth years or recent dates: 30+ means 19xx
    if (us[3].length === 2) y += y >= 30 ? 1900 : 2000;
  } else return undefined;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return undefined;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Maps free-text code status ("DNR/DNI", "Full Code", "POLST: comfort measures") to the chart's choices. */
export function normalizeDirective(value: unknown): Directive | undefined {
  const t = cleanText(value)?.toLowerCase();
  if (!t) return undefined;
  if (t in DIRECTIVES) return t as Directive;
  if (t.includes("comfort")) return "comfort_care";
  const dnr = /\bdnr\b|do not resuscitate|no cpr/.test(t);
  const dni = /\bdni\b|do not intubate/.test(t);
  if (dnr && dni) return "dnr_dni";
  if (dnr) return "dnr";
  if (dni) return "dni";
  if (/full code|full resuscitation|attempt cpr|\bfull\b/.test(t)) return "full_code";
  return undefined;
}

/** Cleans one profile value; returns undefined when the value is empty or invalid for that field. */
export function normalizeProfileValue(key: ProfileKey, value: unknown): string | undefined {
  if (key === "dateOfBirth") return normalizeDate(value);
  if (key === "advanceDirective") return normalizeDirective(value);
  const t = cleanText(value);
  if (!t) return undefined;
  if (key === "poaEmail" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) return undefined;
  return t.slice(0, 2000);
}

export function normalizeProfile(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== "object") return out;
  const src = raw as Record<string, unknown>;
  for (const key of PROFILE_KEYS) {
    const value = normalizeProfileValue(key, src[key]);
    if (value !== undefined) out[key] = value;
  }
  return out;
}

const VITAL_RANGES = {
  weight: [50, 600], systolic: [50, 260], diastolic: [20, 160], pulse: [20, 220],
  oxygenSat: [50, 100], glucose: [20, 800], temperature: [90, 110],
} as const;

function num(value: unknown, [min, max]: readonly [number, number]): number | undefined {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number.parseFloat(value) : NaN;
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
}

/** Turns the AI's raw JSON into a clean extraction, dropping anything empty or out of range. */
export function normalizeExtraction(raw: unknown): Extraction {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const meds = Array.isArray(src.medications) ? src.medications : [];
  const vitals = Array.isArray(src.vitals) ? src.vitals : [];
  return {
    documentKind: cleanText(src.documentKind),
    documentDate: normalizeDate(src.documentDate),
    residentName: cleanText(src.residentName),
    profile: normalizeProfile(src.profile),
    medications: meds.flatMap((m: unknown) => {
      const r = m && typeof m === "object" ? (m as Record<string, unknown>) : {};
      const name = cleanText(r.name);
      if (!name) return [];
      return [{
        name, dose: cleanText(r.dose), route: cleanText(r.route), frequency: cleanText(r.frequency),
        instructions: cleanText(r.instructions), prescriber: cleanText(r.prescriber),
      }];
    }).slice(0, 60),
    hasPhysicianSignature: src.hasPhysicianSignature === true,
    vitals: vitals.flatMap((x: unknown) => {
      const r = x && typeof x === "object" ? (x as Record<string, unknown>) : {};
      const row = {
        date: normalizeDate(r.date),
        weight: num(r.weight, VITAL_RANGES.weight), systolic: num(r.systolic, VITAL_RANGES.systolic),
        diastolic: num(r.diastolic, VITAL_RANGES.diastolic), pulse: num(r.pulse, VITAL_RANGES.pulse),
        oxygenSat: num(r.oxygenSat, VITAL_RANGES.oxygenSat), glucose: num(r.glucose, VITAL_RANGES.glucose),
        temperature: num(r.temperature, VITAL_RANGES.temperature),
      };
      const { date, ...measures } = row;
      return Object.values(measures).some((n) => n !== undefined) ? [{ date, ...measures }] : [];
    }).slice(0, 30),
    clinicalSummary: cleanText(src.clinicalSummary)?.slice(0, 8000),
  };
}

function comparable(key: ProfileKey, value: string): string {
  const t = value.toLowerCase().replace(/\s+/g, " ").trim();
  if (key.toLowerCase().endsWith("phone")) return t.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return t.replace(/[.,;]+$/g, "");
}

export type DiffStatus = "new" | "different" | "same";
export type DiffRow = { key: ProfileKey; label: string; group: string; long: boolean; current: string; found: string; status: DiffStatus };

/** Lines up what the document says against what the chart has now. Only fields the document mentions are returned. */
export function diffProfile(current: Partial<Record<ProfileKey, string | undefined>>, found: Record<string, string>): DiffRow[] {
  return PROFILE_FIELDS.flatMap((f) => {
    const value = found[f.key];
    if (!value) return [];
    const now = current[f.key]?.trim() ?? "";
    const status: DiffStatus = !now ? "new" : comparable(f.key, now) === comparable(f.key, value) ? "same" : "different";
    return [{ key: f.key, label: f.label, group: f.group, long: "long" in f, current: now, found: value, status }];
  });
}

/** Validates the values staff chose to apply. Throws a readable message for the first bad value. */
export function validateApply(values: Record<string, string>): Partial<Record<ProfileKey, string>> {
  const out: Partial<Record<ProfileKey, string>> = {};
  for (const [key, value] of Object.entries(values)) {
    if (!PROFILE_KEYS.includes(key as ProfileKey)) throw new Error(`Unknown field: ${key}`);
    const k = key as ProfileKey;
    const clean = normalizeProfileValue(k, value);
    if (clean === undefined) {
      const label = PROFILE_FIELDS.find((f) => f.key === k)?.label ?? k;
      throw new Error(`${label} isn't valid. Fix it or leave it unchecked.`);
    }
    out[k] = clean;
  }
  return out;
}

/** Shown in the review list: "Full code" rather than "full_code". */
export function displayValue(key: ProfileKey, value: string): string {
  if (key === "advanceDirective") return DIRECTIVES[value as Directive] ?? value;
  return value;
}

// ── Medications, vitals and notes from a document ────────────────────────────

export const MED_ROUTES = ["oral", "topical", "injection", "inhaled", "other"] as const;
export type MedRoute = (typeof MED_ROUTES)[number];
export const TIME_WINDOWS = ["morning", "noon", "evening", "bedtime"] as const;
export type TimeWindow = (typeof TIME_WINDOWS)[number];

/** "PO", "by mouth", "SL", "IM", "subQ", "nebulizer"… mapped to the eMAR's routes. */
export function mapRoute(value: string | undefined): MedRoute {
  const t = (value ?? "").toLowerCase();
  if (!t || /\bpo\b|oral|mouth|\bsl\b|sublingual|tablet|capsule|\bper g?tube\b/.test(t)) return "oral";
  if (/topical|skin|cream|ointment|patch|transdermal|eye|ophth|otic|ear|drop/.test(t)) return "topical";
  if (/inhal|neb|puff|\bmdi\b|nasal/.test(t)) return "inhaled";
  if (/inject|\bim\b|\bsq\b|subq|subcut|\biv\b|intravenous|intramuscular/.test(t)) return "injection";
  return "other";
}

/** As-needed orders ("PRN", "as needed for pain") go on the eMAR without set times. */
export function isPrnOrder(...texts: (string | undefined)[]): boolean {
  return texts.some((s) => /\bprn\b|as needed|when needed|if needed/i.test(s ?? ""));
}

/** Best-guess med pass times from the frequency; staff can change them before adding. */
export function guessTimeWindows(frequency: string | undefined): TimeWindow[] {
  const t = (frequency ?? "").toLowerCase();
  if (/\bqid\b|four times|4 times|every 6 ?h|q6h?\b/.test(t)) return ["morning", "noon", "evening", "bedtime"];
  if (/\btid\b|three times|3 times|every 8 ?h|q8h?\b/.test(t)) return ["morning", "noon", "evening"];
  if (/\bbid\b|twice|two times|2 times|every 12 ?h|q12h?\b/.test(t)) return ["morning", "evening"];
  if (/\bqhs\b|\bhs\b|bedtime|at night|nightly/.test(t)) return ["bedtime"];
  if (/evening|\bpm\b|supper|dinner/.test(t)) return ["evening"];
  if (/noon|lunch|midday/.test(t)) return ["noon"];
  return ["morning"];
}

/** Document vitals carry a date only; pin them to midday UTC so they land on the same day everywhere in the US. */
export function vitalRecordedAt(date: string | undefined, fallback: string): string {
  return `${normalizeDate(date) ?? fallback}T18:00:00.000Z`;
}

export type MedEntry = {
  name: string; dose: string; route: MedRoute; frequency: string; type: "scheduled" | "prn";
  timeWindows: string[]; instructions?: string; prescriber?: string;
};

/** Checks a medication staff are adding from a document. Returns the first problem, or null. */
export function medEntryProblem(m: MedEntry): string | null {
  if (!m.name.trim()) return "Each medication needs a name";
  if (!m.dose.trim()) return `Add the dose for ${m.name}`;
  if (!m.frequency.trim()) return `Add how often ${m.name} is given`;
  if (m.type === "scheduled" && m.timeWindows.length === 0) return `Pick at least one med pass time for ${m.name}`;
  if (m.timeWindows.some((w) => !(TIME_WINDOWS as readonly string[]).includes(w))) return "Unknown med pass time";
  return null;
}
