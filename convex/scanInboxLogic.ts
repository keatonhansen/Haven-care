import { v, type Infer } from "convex/values";
import { DOCUMENT_TYPES } from "./documentTypes.ts";
import { normalizeDate } from "./chartImportLogic.ts";

/** Largest file sent for reading; the AI gateway caps requests at 8 MiB after base64. */
export const MAX_SCAN_BYTES = 5 * 1024 * 1024;
export const SCAN_MIME_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
/** Reading normally takes under a minute; past this the job is treated as failed. */
export const STALE_MS = 10 * 60 * 1000;

export const CERT_TYPES = ["cna_license", "cpr_first_aid", "food_handler", "background_check", "tb_test", "other"] as const;
export type CertType = (typeof CERT_TYPES)[number];

/** Personnel-file papers that don't expire, kept with the employee record. */
export const STAFF_FILE_KINDS = {
  application: "Job application",
  i9: "I-9 employment eligibility",
  w4: "W-4 tax withholding",
  offer_letter: "Offer letter",
  handbook_ack: "Handbook acknowledgment",
  job_description: "Signed job description",
  direct_deposit: "Direct deposit form",
  reference_check: "Reference check",
  other_personnel: "Other personnel document",
} as const;
export type StaffFileKind = keyof typeof STAFF_FILE_KINDS;
export const STAFF_FILE_KEYS = Object.keys(STAFF_FILE_KINDS) as StaffFileKind[];

const CERT_TARGET_LABELS: Record<CertType, string> = {
  cna_license: "CNA license",
  cpr_first_aid: "CPR / First Aid card",
  food_handler: "Food handler permit",
  background_check: "Background check",
  tb_test: "TB test",
  other: "Other certification",
};

export type PersonKind = "staff" | "resident";
export type FilingTarget =
  | { key: string; kind: "cert"; type: CertType; label: string; person: "staff"; group: string }
  | { key: string; kind: "staff_file"; type: StaffFileKind; label: string; person: "staff"; group: string }
  | { key: string; kind: "resident_doc"; type: string; label: string; person: "resident"; group: string }
  // One sheet covers many staff, so it is filed as a training record rather than to one person
  | { key: string; kind: "training"; type: "sheet"; label: string; person: "staff"; group: string }
  // A card can list many doses, so each one becomes its own vaccine record
  | { key: string; kind: "vaccine"; type: "record"; label: string; person: "resident"; group: string };

/** Every place a scanned document can be filed. Keys look like "cert:tb_test". */
export const FILING_TARGETS: FilingTarget[] = [
  { key: "training:sheet", kind: "training", type: "sheet", label: "Training sign-in sheet or certificate", person: "staff", group: "Training" },
  ...CERT_TYPES.map((type) => ({ key: `cert:${type}`, kind: "cert" as const, type, label: CERT_TARGET_LABELS[type], person: "staff" as const, group: "Licenses & certifications" })),
  ...STAFF_FILE_KEYS.map((type) => ({ key: `staff_file:${type}`, kind: "staff_file" as const, type, label: STAFF_FILE_KINDS[type], person: "staff" as const, group: "Onboarding & personnel" })),
  { key: "vaccine:record", kind: "vaccine", type: "record", label: "Vaccine record or TB test", person: "resident", group: "Health records" },
  ...DOCUMENT_TYPES.map((d) => ({ key: `resident_doc:${d.key}`, kind: "resident_doc" as const, type: d.key, label: d.label, person: "resident" as const, group: d.category })),
];

export const targetByKey = (key: string | undefined): FilingTarget | undefined =>
  key ? FILING_TARGETS.find((t) => t.key === key) : undefined;

export const suggestionValidator = v.object({
  personKind: v.optional(v.union(v.literal("staff"), v.literal("resident"))),
  personName: v.optional(v.string()),
  documentKind: v.optional(v.string()),
  target: v.optional(v.string()),
  issuedDate: v.optional(v.string()),
  expiryDate: v.optional(v.string()),
  certNumber: v.optional(v.string()),
  issuingBody: v.optional(v.string()),
  summary: v.optional(v.string()),
});
export type Suggestion = Infer<typeof suggestionValidator>;

const EMPTY = new Set(["", "null", "none", "n/a", "na", "unknown", "not provided", "-"]);

function text(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const t = value.replace(/\s+/g, " ").trim();
  return EMPTY.has(t.toLowerCase()) ? undefined : t.slice(0, max);
}

/** Cleans the AI's raw answer; an unknown target or a target for the wrong kind of person is dropped. */
export function normalizeSuggestion(raw: unknown): Suggestion {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const target = targetByKey(text(src.target, 80));
  const said = src.personKind === "staff" || src.personKind === "resident" ? src.personKind : undefined;
  const personKind = said ?? target?.person;
  return {
    personKind,
    personName: text(src.personName, 120),
    documentKind: text(src.documentKind, 120),
    target: target && target.person === personKind ? target.key : undefined,
    issuedDate: normalizeDate(src.issuedDate),
    expiryDate: normalizeDate(src.expiryDate),
    certNumber: text(src.certNumber, 60),
    issuingBody: text(src.issuingBody, 120),
    summary: text(src.summary, 400),
  };
}

// ── Matching a written name to a person on file ──────────────────────────────

const SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv", "rn", "lpn", "cna", "mt", "md"]);

/** "Doe, Jane A." and "jane a doe" both become ["jane", "a", "doe"]. */
export function nameTokens(name: string): string[] {
  const flipped = name.includes(",") ? name.split(",").slice(1).join(" ") + " " + name.split(",")[0] : name;
  return flipped
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z\s'-]/g, " ")
    .split(/\s+/)
    .map((t) => t.replace(/^['-]+|['-]+$/g, ""))
    .filter((t) => t && !SUFFIXES.has(t));
}

/** 0–1 score for how well a written name fits a person on file. */
export function nameScore(written: string, onFile: string): number {
  const a = nameTokens(written);
  const b = nameTokens(onFile);
  if (a.length === 0 || b.length === 0) return 0;
  if (a.join(" ") === b.join(" ")) return 1;
  const [aFirst, aLast] = [a[0], a[a.length - 1]];
  const [bFirst, bLast] = [b[0], b[b.length - 1]];
  if (aLast === bLast) {
    if (aFirst === bFirst) return 0.95; // middle name or initial differs
    if (aFirst.length === 1 && bFirst.startsWith(aFirst)) return 0.8; // "J. Doe"
    if (aFirst.length >= 3 && bFirst.length >= 3 && (aFirst.startsWith(bFirst.slice(0, 3)) || bFirst.startsWith(aFirst.slice(0, 3)))) return 0.75; // "Kate" / "Katherine"
    return 0.3;
  }
  // First and last swapped on some forms
  if (aFirst === bLast && aLast === bFirst) return 0.85;
  return 0;
}

const MATCH_MIN = 0.75;

/** The single best person for a written name, or null when nobody fits or two people fit equally. */
export function matchPerson<T extends { name: string }>(written: string | undefined, people: T[]): T | null {
  if (!written) return null;
  let best: T | null = null;
  let bestScore = 0;
  let tied = false;
  for (const p of people) {
    const s = nameScore(written, p.name);
    if (s > bestScore) {
      best = p;
      bestScore = s;
      tied = false;
    } else if (s === bestScore && s > 0) tied = true;
  }
  return bestScore >= MATCH_MIN && !tied ? best : null;
}

/** Checks dates staff confirmed before filing. Returns the first problem, or null. */
export function filingDatesProblem(issuedDate?: string, expiryDate?: string): string | null {
  if (issuedDate && !normalizeDate(issuedDate)) return "The issued date isn't a real date";
  if (expiryDate && !normalizeDate(expiryDate)) return "The expiration date isn't a real date";
  if (issuedDate && expiryDate && expiryDate < issuedDate) return "The expiration date is before the issued date";
  return null;
}
