// Pure rules for the security foundation: station lock PINs, masked resident fields,
// break-glass emergency access and the audit log export. Shared by the backend, pages and tests.

/** Wrong PINs allowed before the quick unlock is switched off and a full sign-in is needed. */
export const MAX_PIN_ATTEMPTS = 5;
/** How long one break-glass request opens a record. */
export const BREAK_GLASS_MINUTES = 60;
export const MIN_REASON_LENGTH = 15;
export const MAX_REASON_LENGTH = 500;
/** Most rows one CSV export can hold. */
export const MAX_EXPORT_ROWS = 5000;

export const AUDIT_ACTIONS = {
  PHI_VIEW: "PHI_VIEW",
  BREAK_GLASS: "BREAK_GLASS",
  AUDIT_EXPORT: "AUDIT_EXPORT",
  RECORD_VIEW: "RECORD_VIEW",
  RECORD_PRINT: "RECORD_PRINT",
  RECORD_EXPORT: "RECORD_EXPORT",
  MFA_ENROLLED: "MFA_ENROLLED",
  MFA_FAILED: "MFA_FAILED",
  MFA_RESET: "MFA_RESET",
  SESSION_LOCKED: "SESSION_LOCKED",
  SESSION_ENDED: "SESSION_ENDED",
} as const;

// PINs anyone would guess first
const WEAK_PINS = new Set(["0000", "1111", "2222", "3333", "4444", "5555", "6666", "7777", "8888", "9999", "1234", "4321"]);

/** Error text for a new PIN, or null when it can be saved. */
export function pinProblem(pin: string): string | null {
  if (!/^\d{4}$/.test(pin)) return "Your PIN must be exactly 4 digits";
  if (WEAK_PINS.has(pin)) return "Pick a PIN that's harder to guess";
  return null;
}

export type PinCheck = { ok: true } | { ok: false; attemptsLeft: number; lockedOut: boolean };

/** Result of one unlock try, given how many wrong tries came before it. */
export function pinCheckResult(matched: boolean, failedBefore: number): PinCheck {
  if (matched && failedBefore < MAX_PIN_ATTEMPTS) return { ok: true };
  const failed = Math.min(failedBefore + 1, MAX_PIN_ATTEMPTS);
  return { ok: false, attemptsLeft: MAX_PIN_ATTEMPTS - failed, lockedOut: failed >= MAX_PIN_ATTEMPTS };
}

export function toHex(bytes: ArrayBuffer | Uint8Array): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** SHA-256 of salt + PIN. The PIN itself is never stored. */
export async function hashPin(pin: string, salt: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${pin}`));
  return toHex(digest);
}

// ── Masked resident fields ──────────────────────────────────────────────────

export const PHI_FIELDS = ["ssn", "dob", "diagnosis"] as const;
export type PhiField = (typeof PHI_FIELDS)[number];
export const PHI_FIELD_LABELS: Record<PhiField, string> = {
  ssn: "Social Security number",
  dob: "Date of birth",
  diagnosis: "Primary diagnosis",
};

/** Normalises "123456789" or "123-45-6789" to ###-##-####, or null when it isn't a valid SSN. */
export function normalizeSsn(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length !== 9) return null;
  const [area, group, serial] = [digits.slice(0, 3), digits.slice(3, 5), digits.slice(5)];
  // Numbers the Social Security Administration never issues
  if (area === "000" || area === "666" || area.startsWith("9") || group === "00" || serial === "0000") return null;
  return `${area}-${group}-${serial}`;
}

/** What shows before someone clicks reveal. Only the birth year is shown for DOB. */
export function maskedValue(field: PhiField, value: string | null | undefined): string | null {
  if (!value) return null;
  if (field === "ssn") return "•••-••-••••";
  if (field === "dob") {
    const year = /^(\d{4})-\d{2}-\d{2}/.exec(value)?.[1];
    return year ? `••/••/${year}` : "••/••/••••";
  }
  return "Hidden";
}

/** The first diagnosis in a comma, semicolon or line separated list. */
export function primaryDiagnosis(diagnoses: string | null | undefined): string | null {
  const first = diagnoses?.split(/[,;\n]/).map((d) => d.trim()).find(Boolean);
  return first ?? null;
}

// ── Break-glass ─────────────────────────────────────────────────────────────

export function reasonProblem(reason: string): string | null {
  const r = reason.trim();
  if (r.length < MIN_REASON_LENGTH) return `Describe the emergency in at least ${MIN_REASON_LENGTH} characters`;
  if (r.length > MAX_REASON_LENGTH) return `Keep the reason under ${MAX_REASON_LENGTH} characters`;
  return null;
}

export const isGrantActive = (expiresAt: string, nowIso: string) => expiresAt > nowIso;

export function grantExpiry(nowMs: number): string {
  return new Date(nowMs + BREAK_GLASS_MINUTES * 60_000).toISOString();
}

// ── Audit log ───────────────────────────────────────────────────────────────

export type AuditRowLike = {
  _creationTime: number;
  userName?: string;
  userEmail?: string;
  action: string;
  resourceType: string;
  resourceLabel?: string;
  description: string;
  leadId?: string;
  device?: string;
};

export const AUDIT_CSV_COLUMNS = ["Time (UTC)", "User", "Email", "Action", "Record type", "Record", "Resident ID", "Description"] as const;

// Spreadsheet apps run cells starting with these as formulas
const FORMULA_START = /^[=+\-@\t\r]/;
const safeCell = (s: string) => (FORMULA_START.test(s) ? `'${s}` : s);

export function auditCsvRows(logs: AuditRowLike[]): Record<string, string>[] {
  return logs.map((l) => ({
    "Time (UTC)": new Date(l._creationTime).toISOString(),
    User: safeCell(l.userName ?? ""),
    Email: safeCell(l.userEmail ?? ""),
    Action: safeCell(l.action),
    "Record type": safeCell(l.resourceType),
    Record: safeCell(l.resourceLabel ?? ""),
    "Resident ID": l.leadId ?? "",
    Device: safeCell(l.device ?? ""),
    Description: safeCell(l.description),
  }));
}

/** Start and end of a local YYYY-MM-DD range as epoch ms; end is the last moment of the end day. */
export function dayRangeMs(from: string | undefined, to: string | undefined, tzOffsetMinutes: number): { startMs?: number; endMs?: number } {
  const at = (day: string) => Date.parse(`${day}T00:00:00Z`) + tzOffsetMinutes * 60_000;
  const valid = (d: string | undefined): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(`${d}T00:00:00Z`));
  return {
    startMs: valid(from) ? at(from) : undefined,
    endMs: valid(to) ? at(to) + 86_400_000 - 1 : undefined,
  };
}

// ── Hidden-until-clicked fields on the resident record ─────────────────────

/** What the browser may know about DOB and diagnoses before anyone clicks Show. */
export type LeadPhiHints = { dobMasked: string | null; hasDiagnoses: boolean; hasPrimaryDiagnosis: boolean };

/**
 * A resident record with date of birth and diagnoses removed. Only `security.revealField`
 * sends those values to the browser, and every reveal is logged.
 */
export function redactLeadPhi<L extends { dateOfBirth?: string; diagnoses?: string }>(lead: L) {
  const { dateOfBirth, diagnoses, ...rest } = lead;
  const phi: LeadPhiHints = {
    dobMasked: maskedValue("dob", dateOfBirth),
    hasDiagnoses: !!diagnoses?.trim(),
    hasPrimaryDiagnosis: !!primaryDiagnosis(diagnoses),
  };
  return { ...rest, dateOfBirth: undefined as string | undefined, diagnoses: undefined as string | undefined, phi };
}

/** Reads the hints off a record that came from `leads.get` / `leads.list`. */
export const phiHints = (lead: object): LeadPhiHints =>
  (lead as { phi?: LeadPhiHints }).phi ?? { dobMasked: null, hasDiagnoses: false, hasPrimaryDiagnosis: false };
