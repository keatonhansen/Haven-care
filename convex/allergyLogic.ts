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
