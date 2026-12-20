// Vendor-neutral hand-off with a community's pharmacy: an order sheet to send, a medication-list
// check against the eMAR, and each resident's patient ID in the pharmacy system.

export const MAX_PATIENT_ID_LENGTH = 40;
export const MAX_RECONCILE_ROWS = 1000;

export const ORDER_COLUMNS = [
  "Order Date", "Pharmacy Patient ID", "Resident", "Date of Birth", "Unit", "Medication", "Dose", "Route",
  "Directions", "PRN", "Quantity", "Refills", "Prescriber", "Instructions", "New or Refill", "Order Ref",
] as const;

export type OrderInput = {
  _id: string;
  submittedAt: string;
  medicationName: string;
  dose: string;
  route: string;
  frequency: string;
  type: "scheduled" | "prn";
  quantity?: string;
  refills?: number;
  physicianName: string;
  instructions?: string;
  refillOfMedicationId?: string;
};

export type ResidentInfo = { name: string; dob: string; unit: string; patientId: string };

export function orderRow(o: OrderInput, r: ResidentInfo): Record<(typeof ORDER_COLUMNS)[number], string> {
  return {
    "Order Date": o.submittedAt.slice(0, 10),
    "Pharmacy Patient ID": r.patientId,
    Resident: r.name,
    "Date of Birth": r.dob,
    Unit: r.unit,
    Medication: o.medicationName,
    Dose: o.dose,
    Route: o.route,
    Directions: o.frequency,
    PRN: o.type === "prn" ? "Yes" : "No",
    Quantity: o.quantity ?? "",
    Refills: o.refills === undefined ? "" : String(o.refills),
    Prescriber: o.physicianName,
    Instructions: o.instructions ?? "",
    "New or Refill": o.refillOfMedicationId ? "Refill" : "New",
    "Order Ref": o._id.slice(-8).toUpperCase(),
  };
}

export function cleanPatientId(raw: string): { ok: true; value: string } | { ok: false; message: string } {
  const value = raw.trim();
  if (value.length > MAX_PATIENT_ID_LENGTH) return { ok: false, message: `Keep IDs under ${MAX_PATIENT_ID_LENGTH} characters` };
  if (/[\r\n,]/.test(value)) return { ok: false, message: "IDs can't contain commas or line breaks" };
  return { ok: true, value };
}

// ─── Reading the pharmacy's medication list ───────────────────────────────────

export type PharmacyRow = { record: number; patientId: string; name: string; medication: string; dose: string };

// Pharmacy exports name their columns differently; match by normalized header
const ALIASES = {
  patientId: ["patient id", "patientid", "pharmacy patient id", "resident id", "mrn", "patient number", "patient #", "id"],
  name: ["resident", "resident name", "patient", "patient name", "name"],
  first: ["first name", "first", "patient first name"],
  last: ["last name", "last", "patient last name"],
  medication: ["medication", "drug", "drug name", "medication name", "description", "item"],
  dose: ["strength", "dose", "dosage"],
} as const;

export const normalizeHeader = (h: string) => h.trim().toLowerCase().replace(/[_\s]+/g, " ");

function pick(rec: Record<string, string>, keys: readonly string[]) {
  for (const k of keys) {
    const v = rec[k]?.trim();
    if (v) return v;
  }
  return "";
}

/** Which required columns are missing from the file's headers (already normalized). */
export function missingColumns(headers: string[]): string[] {
  const has = (keys: readonly string[]) => keys.some((k) => headers.includes(k));
  const out: string[] = [];
  if (!has(ALIASES.medication)) out.push("Medication or Drug");
  if (!has(ALIASES.patientId) && !has(ALIASES.name) && !(has(ALIASES.first) && has(ALIASES.last))) out.push("Patient ID or Resident name");
  return out;
}

/** One data record (headers already normalized) to a pharmacy row; null when it has no medication. */
export function mapPharmacyRecord(rec: Record<string, string>, record: number): PharmacyRow | null {
  const medication = pick(rec, ALIASES.medication);
  if (!medication) return null;
  const first = pick(rec, ALIASES.first);
  const last = pick(rec, ALIASES.last);
  return {
    record,
    patientId: pick(rec, ALIASES.patientId),
    name: pick(rec, ALIASES.name) || [first, last].filter(Boolean).join(" "),
    medication,
    dose: pick(rec, ALIASES.dose),
  };
}

// ─── Comparing against the eMAR ───────────────────────────────────────────────

/** "Smith, Jane" and "jane  smith" both become "jane smith". */
export function normalizeName(name: string): string {
  const t = name.trim().toLowerCase().replace(/\s+/g, " ");
  const comma = t.match(/^([^,]+),\s*(.+)$/);
  return (comma ? `${comma[2]} ${comma[1]}` : t).replace(/[^a-z\s'-]/g, "").trim();
}

/** The drug's main word: "Metoprolol Tartrate 25 MG Tab" → "metoprolol". */
export function drugKey(name: string): string {
  return name.toLowerCase().match(/[a-z][a-z-]{2,}/)?.[0] ?? name.trim().toLowerCase();
}

/** Strength with spacing and case removed, so "10 mg" equals "10MG". Empty when there is no number. */
export function doseKey(dose: string): string {
  const m = dose.toLowerCase().replace(/\s+/g, "").match(/\d+(\.\d+)?(mg|mcg|g|ml|units?|%|meq)?/g);
  return m ? m.join("/") : "";
}

export type EmarResident = { leadId: string; name: string; patientId: string; meds: { name: string; dose: string }[] };

export type ResidentResult = {
  leadId: string;
  name: string;
  notOnEmar: { medication: string; dose: string }[];
  notAtPharmacy: { medication: string; dose: string }[];
  doseDiffers: { medication: string; emarDose: string; pharmacyDose: string }[];
};

export type ReconcileResult = {
  residents: ResidentResult[];
  unmatched: { record: number; name: string; patientId: string; medication: string }[];
  matchedRows: number;
  /** Residents with nothing on the pharmacy list at all (not compared, so they aren't flagged) */
  notOnList: number;
};

/**
 * Compare the pharmacy's active medication list with each resident's active eMAR meds.
 * Rows match a resident by pharmacy patient ID first, then by full name. Residents missing
 * from the list entirely are counted, not flagged, since the file may cover only some residents.
 */
export function reconcile(rows: PharmacyRow[], residents: EmarResident[]): ReconcileResult {
  const byId = new Map(residents.filter((r) => r.patientId).map((r) => [r.patientId.toLowerCase(), r]));
  const byName = new Map(residents.map((r) => [normalizeName(r.name), r]));
  const grouped = new Map<string, PharmacyRow[]>();
  const unmatched: ReconcileResult["unmatched"] = [];

  for (const row of rows) {
    const res = (row.patientId && byId.get(row.patientId.toLowerCase())) || (row.name && byName.get(normalizeName(row.name)));
    if (!res) {
      unmatched.push({ record: row.record, name: row.name, patientId: row.patientId, medication: row.medication });
      continue;
    }
    grouped.set(res.leadId, [...(grouped.get(res.leadId) ?? []), row]);
  }

  const results: ResidentResult[] = [];
  for (const res of residents) {
    const list = grouped.get(res.leadId);
    if (!list) continue;
    const pharmacy = new Map(list.map((r) => [drugKey(r.medication), r]));
    const emar = new Map(res.meds.map((m) => [drugKey(m.name), m]));
    const out: ResidentResult = { leadId: res.leadId, name: res.name, notOnEmar: [], notAtPharmacy: [], doseDiffers: [] };
    for (const [key, p] of pharmacy) {
      const m = emar.get(key);
      if (!m) out.notOnEmar.push({ medication: p.medication, dose: p.dose });
      else if (doseKey(p.dose) && doseKey(m.dose) && doseKey(p.dose) !== doseKey(m.dose)) {
        out.doseDiffers.push({ medication: m.name, emarDose: m.dose, pharmacyDose: p.dose });
      }
    }
    for (const [key, m] of emar) if (!pharmacy.has(key)) out.notAtPharmacy.push({ medication: m.name, dose: m.dose });
    if (out.notOnEmar.length || out.notAtPharmacy.length || out.doseDiffers.length) results.push(out);
  }
  results.sort((a, b) => a.name.localeCompare(b.name));
  return {
    residents: results,
    unmatched,
    matchedRows: rows.length - unmatched.length,
    notOnList: residents.filter((r) => !grouped.has(r.leadId)).length,
  };
}

export const orderFileName = (locationName: string, isoNow: string) =>
  `${locationName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "community"}-pharmacy-orders-${isoNow.slice(0, 10)}.csv`;
