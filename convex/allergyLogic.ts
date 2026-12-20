// Pure rules for reading the free-text allergy field (shared by pages, backend, and tests).

export type AllergyStatus = "allergies" | "nkda" | "not_recorded";

// Entries that explicitly mean "this resident has no known allergies"
const NO_ALLERGY_ENTRIES = new Set([
  "NKDA", "NKA", "NKMA", "NKFA",
  "NO KNOWN ALLERGIES", "NO KNOWN DRUG ALLERGIES", "NO KNOWN DRUG ALLERGY", "NO KNOWN FOOD ALLERGIES",
  "NO ALLERGIES", "NONE", "NONE KNOWN", "NO FOOD ALLERGIES",
]);

// Placeholders that mean nobody has filled it in yet
const PLACEHOLDER_ENTRIES = new Set(["N/A", "NA", "UNKNOWN", "TBD", "?", "-", "PENDING"]);

const normalize = (entry: string) => entry.trim().replace(/\.+$/, "").replace(/\./g, "").replace(/\s+/g, " ").toUpperCase();

/** True when a free-text field is empty or only a placeholder like "N/A" or "TBD", i.e. nobody has filled it in. */
export function isPlaceholderText(raw: string | undefined | null): boolean {
  const n = normalize(raw ?? "");
  return n === "" || PLACEHOLDER_ENTRIES.has(n);
}

/** The real allergies listed, without "NKDA"-style entries or placeholders. */
export function listAllergies(raw: string | undefined | null): string[] {
  if (!raw) return [];
  return raw
    .split(/[,;\n]/)
    .map((e) => e.trim())
    .filter((e) => {
      const n = normalize(e);
      return n !== "" && !NO_ALLERGY_ENTRIES.has(n) && !PLACEHOLDER_ENTRIES.has(n);
    });
}

/**
 * "allergies" only when at least one real allergy is listed. "nkda" when staff recorded that there
 * are none. "not_recorded" when the field is empty or just a placeholder, so staff know to fill it in.
 */
export function allergyStatus(raw: string | undefined | null): AllergyStatus {
  if (listAllergies(raw).length > 0) return "allergies";
  const entries = (raw ?? "").split(/[,;\n]/).map(normalize).filter(Boolean);
  return entries.some((e) => NO_ALLERGY_ENTRIES.has(e)) ? "nkda" : "not_recorded";
}

export const ALLERGY_STATUS_LABELS: Record<AllergyStatus, string> = {
  allergies: "Has allergies",
  nkda: "NKDA",
  not_recorded: "Allergies not recorded",
};

// ─── Order-time allergy check ────────────────────────────────────────────────

// Words that say nothing about the drug itself, on either side of the match
const FILLER_WORDS = new Set([
  "drug", "drugs", "medication", "medications", "allergy", "allergies", "allergic", "reaction", "rash", "hives",
  "swelling", "nausea", "intolerance", "food", "foods", "severe", "mild", "tablet", "tablets", "capsule", "capsules",
  "cream", "ointment", "oral", "extended", "release", "solution", "injection", "spray", "drops", "patch", "daily",
  "with", "and", "the",
]);

// A few common drug classes, so "Penicillin" also catches amoxicillin. A safety net, not a drug database.
const CLASS_MEMBERS: { allergy: RegExp; drug: RegExp; label: string }[] = [
  { allergy: /penicillin|\bpcn\b/, drug: /cillin\b|augmentin/, label: "penicillin class" },
  { allergy: /\bsulfa|sulfonamide/, drug: /sulfa|bactrim|septra/, label: "sulfa class" },
  { allergy: /nsaid/, drug: /ibuprofen|naproxen|aspirin|meloxicam|diclofenac|ketorolac|celecoxib|indomethacin|motrin|advil|aleve/, label: "NSAID class" },
  { allergy: /cephalosporin/, drug: /\bcef|\bceph|keflex/, label: "cephalosporin class" },
];

const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const keyWords = (s: string) => clean(s).split(" ").filter((w) => w.length >= 4 && !FILLER_WORDS.has(w));

/**
 * The resident's listed allergies that a new order for `medName` matches, each with why.
 * Matches when the allergy names the drug, the drug names the allergy, or the drug is in an allergic class.
 * "NKDA" and placeholders never match. Errs toward flagging: a nurse can override with a reason.
 */
export function allergyMatches(medName: string, rawAllergies: string | undefined | null): { allergy: string; why: string }[] {
  const med = clean(medName);
  const medWords = keyWords(medName);
  const hits: { allergy: string; why: string }[] = [];
  for (const allergy of listAllergies(rawAllergies)) {
    // "Penicillin (rash)" or "Codeine - nausea": the reaction is not part of the drug name
    const core = clean(allergy.replace(/\([^)]*\)/g, " ").split(/\s[-–:]\s|:/)[0]);
    if (core.length < 3) continue;
    const allergyWords = keyWords(core);
    if (med.includes(core) || allergyWords.some((w) => med.includes(w)) || medWords.some((w) => core.includes(w))) {
      hits.push({ allergy, why: "same drug" });
      continue;
    }
    const cls = CLASS_MEMBERS.find((c) => c.allergy.test(core) && c.drug.test(med));
    if (cls) hits.push({ allergy, why: cls.label });
  }
  return hits;
}
