// Vendor-neutral hand-off with outside providers (doctor offices, home health, hospice): a resident
// summary sheet to send, a schedule import that books outside visits, and each resident's patient ID.
import { normalizeHeader, normalizeName } from "./pharmacyLinkLogic.ts";
import { OUTSIDE_VISIT_TYPES, type OutsideVisitType } from "./outsideVisitLogic.ts";

export { normalizeHeader, normalizeName };
export const MAX_IMPORT_ROWS = 500;
export const DEFAULT_VISIT_MINUTES = 60;

export const SUMMARY_COLUMNS = [
  "Provider Patient ID", "Resident", "Preferred Name", "Date of Birth", "Unit", "Care Level", "Move-in Date",
  "Code Status", "Allergies", "Diagnoses", "Active Medications", "Primary Physician", "Home Health", "Hospice",
  "Preferred Hospital", "Mobility Aids", "Diet", "Primary Insurance", "Primary Insurance ID", "Medicare", "Medicaid",
  "POA", "POA Phone",
] as const;
export type SummaryRow = Record<(typeof SUMMARY_COLUMNS)[number], string>;

// ─── Reading a provider's appointment schedule ────────────────────────────────

const ALIASES = {
  patientId: ["patient id", "patientid", "provider patient id", "mrn", "chart number", "chart #", "patient number", "patient #", "account number", "id"],
  name: ["patient", "patient name", "resident", "resident name", "name"],
  first: ["first name", "first", "patient first name"],
  last: ["last name", "last", "patient last name"],
  date: ["date", "appointment date", "appt date", "visit date", "start date", "scheduled date"],
  time: ["time", "start time", "appointment time", "appt time", "visit time", "start"],
  minutes: ["duration", "minutes", "length", "duration minutes", "duration (min)"],
  provider: ["provider", "provider name", "doctor", "physician", "clinician", "resource", "rendering provider"],
  type: ["type", "visit type", "appointment type", "appt type", "specialty", "department"],
  reason: ["reason", "visit reason", "reason for visit", "chief complaint", "description", "notes", "comments"],
  location: ["location", "office", "clinic", "facility", "address", "place of service"],
} as const;

function pick(rec: Record<string, string>, keys: readonly string[]) {
  for (const k of keys) {
    const val = rec[k]?.trim();
    if (val) return val;
  }
  return "";
}

/** Which required columns are missing from the file's headers (already normalized). */
export function missingScheduleColumns(headers: string[]): string[] {
  const has = (keys: readonly string[]) => keys.some((k) => headers.includes(k));
  const out: string[] = [];
  if (!has(ALIASES.date)) out.push("Date");
  if (!has(ALIASES.patientId) && !has(ALIASES.name) && !(has(ALIASES.first) && has(ALIASES.last))) out.push("Patient ID or Patient name");
  return out;
}

export type ScheduleRecord = {
  record: number;
  patientId: string;
  name: string;
  date: string;
  time: string;
  minutes: string;
  providerName: string;
  type: string;
  reason: string;
  location: string;
};

/** One data record (headers already normalized) to raw schedule fields. */
export function mapScheduleRecord(rec: Record<string, string>, record: number): ScheduleRecord {
  const first = pick(rec, ALIASES.first);
  const last = pick(rec, ALIASES.last);
  return {
    record,
    patientId: pick(rec, ALIASES.patientId),
    name: pick(rec, ALIASES.name) || [first, last].filter(Boolean).join(" "),
    date: pick(rec, ALIASES.date),
    time: pick(rec, ALIASES.time),
    minutes: pick(rec, ALIASES.minutes),
    providerName: pick(rec, ALIASES.provider),
    type: pick(rec, ALIASES.type),
    reason: pick(rec, ALIASES.reason),
    location: pick(rec, ALIASES.location),
  };
}

export type DateParts = { year: number; month: number; day: number };
export type TimeParts = { hour: number; minute: number };

/** "2026-12-20", "12/20/2026" or "12/20/26" (US order, as provider systems export). */
export function parseDateParts(raw: string): DateParts | null {
  const s = raw.trim().split(/[ T]/)[0];
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  let year: number, month: number, day: number;
  if (m) {
    [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  } else {
    m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/);
    if (!m) return null;
    [month, day, year] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (year < 100) year += 2000;
  }
  if (month < 1 || month > 12 || day < 1) return null;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > daysInMonth) return null;
  return { year, month, day };
}

/** "9:30 AM", "9am", "14:00", "1430". Empty means the time wasn't given. */
export function parseTimeParts(raw: string): TimeParts | null {
  const s = raw.trim().toLowerCase().replace(/\./g, "");
  const m = s.match(/^(\d{1,2})(?::?(\d{2}))?(?::\d{2})?\s*(am|pm|a|p)?$/);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = m[2] ? Number(m[2]) : 0;
  const ampm = m[3];
  if (minute > 59) return null;
  if (ampm) {
    if (hour < 1 || hour > 12) return null;
    if (ampm.startsWith("p") && hour !== 12) hour += 12;
    if (ampm.startsWith("a") && hour === 12) hour = 0;
  } else if (hour > 23) return null;
  return { hour, minute };
}

/** Duration in minutes from "30", "45 min" or "1:00"; the default when blank or unreadable. */
export function parseMinutes(raw: string): number {
  const s = raw.trim().toLowerCase();
  const hm = s.match(/^(\d{1,2}):(\d{2})$/);
  const n = hm ? Number(hm[1]) * 60 + Number(hm[2]) : Number(s.match(/^\d+/)?.[0] ?? NaN);
  return Number.isFinite(n) && n >= 5 && n <= 12 * 60 ? n : DEFAULT_VISIT_MINUTES;
}

const TYPE_WORDS: [OutsideVisitType, RegExp][] = [
  ["dental", /dent|oral|tooth|teeth|hygien/],
  ["vision", /eye|vision|optom|ophthal|retina/],
  ["hearing", /hear|audio|ent\b/],
  ["specialist", /cardio|neuro|ortho|derm|onc|uro|gastro|pulmon|nephro|rheum|endo|podiat|psych|special|surg/],
];

/** A provider's visit type in our terms; plain doctor visits when nothing matches. */
export function mapVisitType(raw: string): OutsideVisitType {
  const s = raw.trim().toLowerCase();
  if ((OUTSIDE_VISIT_TYPES as readonly string[]).includes(s)) return s as OutsideVisitType;
  return TYPE_WORDS.find(([, re]) => re.test(s))?.[0] ?? "doctor";
}

export type ImportResident = { leadId: string; name: string; patientId: string };

/** Match a schedule row to a current resident: provider patient ID first, then full name. */
export function matchResident<T extends ImportResident>(row: { patientId: string; name: string }, residents: T[]): T | null {
  if (row.patientId) {
    const id = row.patientId.toLowerCase();
    const hit = residents.find((r) => r.patientId && r.patientId.toLowerCase() === id);
    if (hit) return hit;
  }
  if (!row.name) return null;
  const name = normalizeName(row.name);
  return residents.find((r) => normalizeName(r.name) === name) ?? null;
}

export const summaryFileName = (locationName: string, isoNow: string) =>
  `${locationName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "community"}-resident-summary-${isoNow.slice(0, 10)}.csv`;
