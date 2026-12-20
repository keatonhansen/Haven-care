// Utah staff readiness rules (UCA 26B-2-120 DACS, R432-270-9, R432-270-16(3), R432-270-27(1)).
// Pure functions only: the backend, the pages and the tests share them.
import { v } from "convex/values";
import { addDaysToDate, daysBetween, reviewStatus } from "./clinicalReviewLogic.ts";
import { AREA_OWNER, CREDENTIAL_SOON_DAYS, type AreaKey, type ItemStatus, type ReadinessItem } from "./surveyReadinessLogic.ts";

// ─── DACS background clearance ──────────────────────────────────────────────

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const isDay = (d: string | undefined): d is string => !!d && DAY_RE.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));

/** Error text for a DACS entry, or null when it can be saved. */
export function dacsProblem(input: { status: string; number?: string; clearedOn?: string; expiresOn?: string }): string | null {
  if ((input.number?.length ?? 0) > 60) return "Keep the DACS number under 60 characters";
  if (input.clearedOn && !isDay(input.clearedOn)) return "Pick a valid clearance date";
  if (input.expiresOn && !isDay(input.expiresOn)) return "Pick a valid renewal date";
  if (input.status === "cleared" && !input.clearedOn) return "Enter the date DACS cleared this person";
  if (input.status === "cleared" && !input.number?.trim()) return "Enter the DACS clearance number";
  if (input.clearedOn && input.expiresOn && input.expiresOn < input.clearedOn) return "The renewal date must be after the clearance date";
  return null;
}

/** Error text for a 1:1 training session, or null when it can be saved. */
export function sessionProblem(input: { date: string; hours: number; topic: string; trainerName: string }, today: string): string | null {
  if (!isDay(input.date)) return "Pick a valid session date";
  if (input.date > today) return "Sessions can't be dated in the future";
  if (!Number.isFinite(input.hours) || input.hours < 0.25 || input.hours > SESSION_MAX_HOURS) return `Hours must be between 0.25 and ${SESSION_MAX_HOURS}`;
  if (!input.topic.trim()) return "Say what was trained";
  if (input.topic.length > 200) return "Keep the topic under 200 characters";
  if (!input.trainerName.trim()) return "Enter the trainer's name";
  return null;
}

export const DACS_STATUSES = ["pending", "cleared", "expired", "denied"] as const;
export type DacsStatus = (typeof DACS_STATUSES)[number];
export type DacsState = {
  status: DacsStatus | "missing";
  /** "legacy" = only an older background check certificate is on file */
  source: "dacs" | "legacy" | "none";
  expiresOn: string | null;
};
export const dacsStatusValidator = v.union(...DACS_STATUSES.map((s) => v.literal(s)));
export const DACS_LABELS: Record<DacsState["status"], string> = {
  pending: "DACS pending", cleared: "DACS cleared", expired: "DACS expired", denied: "DACS denied", missing: "No DACS on file",
};

export type DacsInput = {
  status?: DacsStatus;
  expiresOn?: string;
  /** Latest background check certificate expiry: undefined = none, "" = on file without expiry */
  legacyExpiry?: string;
};

/** The DACS status that counts on `onDate`. Structured DACS wins; an old background check cert counts until it expires. */
export function effectiveDacs(input: DacsInput, onDate: string): DacsState {
  if (input.status) {
    const expiresOn = input.expiresOn ?? null;
    if (input.status === "cleared" && expiresOn && expiresOn < onDate) return { status: "expired", source: "dacs", expiresOn };
    return { status: input.status, source: "dacs", expiresOn };
  }
  if (input.legacyExpiry !== undefined) {
    const expiresOn = input.legacyExpiry || null;
    return { status: expiresOn && expiresOn < onDate ? "expired" : "cleared", source: "legacy", expiresOn };
  }
  return { status: "missing", source: "none", expiresOn: null };
}

/** Only a cleared employee may work a solo shift or take resident work alone. */
export const canWorkSolo = (s: DacsState) => s.status === "cleared";

export const OVERRIDE_REASON_MIN = 10;
export const OVERRIDE_REASON_MAX = 500;

/** Error text for a Supervised Onboarding Override reason, or null when it can be used. */
export function overrideProblem(reason: string | undefined): string | null {
  const r = reason?.trim() ?? "";
  if (r.length < OVERRIDE_REASON_MIN) return "Explain who will supervise and why (at least 10 characters)";
  if (r.length > OVERRIDE_REASON_MAX) return `Keep the reason under ${OVERRIDE_REASON_MAX} characters`;
  return null;
}

/** Why a solo assignment is blocked, for the error message. */
export function dacsBlockMessage(name: string, s: DacsState): string {
  const why = s.status === "missing" ? "has no DACS clearance on file" : `is ${DACS_LABELS[s.status].replace("DACS ", "DACS-")}`;
  return `${name} ${why}. Solo work is blocked until DACS is Cleared. An administrator can add a Supervised Onboarding Override with a reason.`;
}

type Due = { status: ItemStatus; dueDate: string | null; detail: string };

export function dacsDue(s: DacsState, today: string): Due {
  switch (s.status) {
    case "missing": return { status: "overdue", dueDate: null, detail: "No DACS clearance on file" };
    case "denied": return { status: "overdue", dueDate: null, detail: "DACS denied: may not work with residents" };
    case "pending": return { status: "due_soon", dueDate: null, detail: "DACS pending: supervised work only" };
    case "expired": return { status: "overdue", dueDate: s.expiresOn, detail: "DACS clearance expired" };
    case "cleared":
      if (!s.expiresOn) return { status: "ok", dueDate: null, detail: s.source === "legacy" ? "Background check on file" : "Cleared" };
      return s.expiresOn <= addDaysToDate(today, CREDENTIAL_SOON_DAYS)
        ? { status: "due_soon", dueDate: s.expiresOn, detail: "DACS renewal due soon" }
        : { status: "ok", dueDate: s.expiresOn, detail: "Cleared" };
  }
}

// ─── TB testing ─────────────────────────────────────────────────────────────

export const TB_BASELINE_DAYS = 14;
export const TB_ANNUAL_DAYS = 365;
export const TB_METHODS = ["two_step_mantoux", "igra"] as const;
export const TB_RESULTS = ["negative", "positive", "pending"] as const;
export const TB_METHOD_LABELS: Record<(typeof TB_METHODS)[number], string> = { two_step_mantoux: "2-step Mantoux", igra: "IGRA blood test" };
export const tbMethodValidator = v.union(...TB_METHODS.map((m) => v.literal(m)));
export const tbResultValidator = v.union(...TB_RESULTS.map((m) => v.literal(m)));

export type TbInput = {
  hireDate?: string;
  baselineDate?: string;
  baselineResult?: (typeof TB_RESULTS)[number];
  knownPositive?: boolean;
  annualScreenDate?: string;
  /** Older TB certificate expiry, used only when no structured baseline is recorded */
  legacyExpiry?: string;
};

/** Next annual screening: a year after the latest screening or baseline. */
export function tbNextDue(input: TbInput): string | null {
  const last = [input.annualScreenDate, input.baselineDate].filter((d): d is string => !!d).sort().pop();
  return last ? addDaysToDate(last, TB_ANNUAL_DAYS) : null;
}

export function tbDue(input: TbInput, today: string): Due {
  const hasBaseline = input.knownPositive || (!!input.baselineDate && input.baselineResult !== "pending");
  if (!hasBaseline) {
    if (input.legacyExpiry !== undefined && !input.baselineDate) {
      if (!input.legacyExpiry) return { status: "ok", dueDate: null, detail: "TB test on file" };
      if (input.legacyExpiry < today) return { status: "overdue", dueDate: input.legacyExpiry, detail: "TB test expired" };
      return input.legacyExpiry <= addDaysToDate(today, CREDENTIAL_SOON_DAYS)
        ? { status: "due_soon", dueDate: input.legacyExpiry, detail: "TB test due soon" }
        : { status: "ok", dueDate: input.legacyExpiry, detail: "TB test current" };
    }
    const pending = input.baselineResult === "pending" && !!input.baselineDate;
    if (!input.hireDate) return { status: "overdue", dueDate: null, detail: pending ? "Baseline TB result pending" : "No baseline TB test on file" };
    const due = addDaysToDate(input.hireDate, TB_BASELINE_DAYS);
    if (due < today) return { status: "overdue", dueDate: due, detail: pending ? "Baseline TB result past the 14-day deadline" : "No baseline TB within 14 days of hire" };
    return { status: "due_soon", dueDate: due, detail: pending ? "Baseline TB result pending" : "Baseline 2-step TB due within 14 days of hire" };
  }
  const next = tbNextDue(input);
  const prefix = input.knownPositive || input.baselineResult === "positive" ? "Annual TB symptom screen" : "Annual TB screening";
  if (!next) return { status: "overdue", dueDate: null, detail: `${prefix} not on file` };
  if (next < today) return { status: "overdue", dueDate: next, detail: `${prefix} overdue` };
  if (next <= addDaysToDate(today, CREDENTIAL_SOON_DAYS)) return { status: "due_soon", dueDate: next, detail: `${prefix} due soon` };
  return { status: "ok", dueDate: next, detail: `${prefix} current` };
}

// ─── 30-day orientation ─────────────────────────────────────────────────────

export const ORIENTATION_TOPICS = [
  { key: "job_description", label: "Job description & duties" },
  { key: "ethics_rights", label: "Ethics, confidentiality & resident rights" },
  { key: "fire_disaster", label: "Fire & disaster plan" },
  { key: "policies", label: "Policies & procedures" },
  { key: "abuse_reporting", label: "Abuse, neglect & exploitation reporting" },
  { key: "infection_care", label: "Infection control & care procedures" },
  { key: "core_competency", label: "Core competency" },
] as const;
export type OrientationTopic = (typeof ORIENTATION_TOPICS)[number]["key"];
export const orientationTopicValidator = v.union(...ORIENTATION_TOPICS.map((t) => v.literal(t.key)));
export const ORIENTATION_DAYS = 30;

export type OrientationInput = {
  hireDate?: string;
  items: Partial<Record<string, { completedOn: string }>>;
  signedOn?: string;
  /** Completed date from the older single-field orientation record */
  legacyCompletedOn?: string;
};

export type OrientationProgress = Due & { done: number; total: number; daysLeft: number | null; signed: boolean };

export function orientationProgress(input: OrientationInput, today: string): OrientationProgress {
  const total = ORIENTATION_TOPICS.length;
  const done = ORIENTATION_TOPICS.filter((t) => input.items[t.key]?.completedOn).length;
  const dueDate = input.hireDate ? addDaysToDate(input.hireDate, ORIENTATION_DAYS) : null;
  const daysLeft = dueDate ? daysBetween(today, dueDate) : null;
  const signed = !!input.signedOn || !!input.legacyCompletedOn;
  const base = { done, total, dueDate, daysLeft, signed };
  if (signed) return { ...base, status: "ok", detail: input.signedOn ? "Signed off by supervisor" : "Orientation completed" };
  if (!dueDate) return { ...base, status: "overdue", detail: `${done} of ${total} topics · hire date missing` };
  // Any unfinished orientation is at least amber: the clock runs from day one
  if (dueDate < today) return { ...base, status: "overdue", detail: `${done} of ${total} topics · Day-30 deadline passed` };
  return { ...base, status: "due_soon", detail: `${done} of ${total} topics · ${daysLeft} day${daysLeft === 1 ? "" : "s"} left` };
}

/** Error text for a supervisor sign-off, or null when every topic is done. */
export function signOffProblem(input: OrientationInput): string | null {
  const missing = ORIENTATION_TOPICS.filter((t) => !input.items[t.key]?.completedOn);
  if (missing.length) return `Complete every topic first: ${missing.map((t) => t.label).join(", ")}`;
  return null;
}

// ─── 16-hour one-on-one job training ────────────────────────────────────────

export const ONE_ON_ONE_HOURS = 16;
export const SECURE_UNIT_HOURS = 4;
/** Deadline counted from hire, aligned with the 30-day orientation window */
export const ONE_ON_ONE_DAYS = 30;
export const DIRECT_CARE_ROLES = ["cna", "med_tech", "nursing", "clinical"] as const;
export const SESSION_MAX_HOURS = 12;

export type OneOnOneInput = {
  role?: string;
  hireDate?: string;
  directCare?: boolean;
  cnaExempt?: boolean;
  /** Type II community with a secure (memory care) unit */
  secureRequired: boolean;
  sessions: Array<{ hours: number; secureUnit: boolean }>;
  /** Hours from the older single-field 16-hour record */
  legacyHours?: number;
};

export type OneOnOneProgress = Due & {
  required: boolean; exempt: boolean; hours: number; secureHours: number; secureRequired: boolean;
};

export const isDirectCare = (input: Pick<OneOnOneInput, "role" | "directCare">) =>
  input.directCare ?? (DIRECT_CARE_ROLES as readonly string[]).includes(input.role ?? "");
export const isCnaExempt = (input: Pick<OneOnOneInput, "role" | "cnaExempt">) => input.cnaExempt ?? input.role === "cna";

export function oneOnOneProgress(input: OneOnOneInput, today: string): OneOnOneProgress {
  const hours = input.sessions.reduce((s, x) => s + x.hours, 0) + (input.legacyHours ?? 0);
  const secureHours = input.sessions.filter((x) => x.secureUnit).reduce((s, x) => s + x.hours, 0);
  const base = { hours, secureHours, secureRequired: input.secureRequired };
  if (!isDirectCare(input)) return { ...base, required: false, exempt: false, status: "ok", dueDate: null, detail: "Not a direct-care role" };
  if (isCnaExempt(input)) return { ...base, required: false, exempt: true, status: "ok", dueDate: null, detail: "CNA exempt" };
  const missing: string[] = [];
  if (hours < ONE_ON_ONE_HOURS) missing.push(`${fmtHours(hours)} of ${ONE_ON_ONE_HOURS} h`);
  if (input.secureRequired && secureHours < SECURE_UNIT_HOURS) missing.push(`${fmtHours(secureHours)} of ${SECURE_UNIT_HOURS} h secure unit`);
  const dueDate = input.hireDate ? addDaysToDate(input.hireDate, ONE_ON_ONE_DAYS) : null;
  const common = { ...base, required: true, exempt: false, dueDate };
  if (missing.length === 0) return { ...common, status: "ok", detail: `${fmtHours(hours)} h documented` };
  const status: ItemStatus = !dueDate || dueDate < today ? "overdue" : "due_soon";
  return { ...common, status, detail: missing.join(" · ") };
}

export const fmtHours = (h: number) => (Number.isInteger(h) ? String(h) : h.toFixed(1));

// ─── Annual in-service and administrator CPE ────────────────────────────────

export const ADMIN_CORE_HOURS = 4;
export const ADMIN_CPE_HOURS = 6;
export const CPE_TOPICS = { core: "admin_core_competency", cpe: "admin_cpe" } as const;

export type CellState = "complete" | "due_soon" | "overdue" | "open";

/** One matrix cell: complete, or how close the Dec 31 deadline is. */
export function trainingCellState(done: boolean, year: number, today: string): CellState {
  if (done) return "complete";
  const s = reviewStatus(`${year}-12-31`, today);
  return s === "ok" ? "open" : s;
}

export function cpeState(coreHours: number, cpeHours: number, year: number, today: string): { state: CellState; detail: string } {
  const done = coreHours >= ADMIN_CORE_HOURS && cpeHours >= ADMIN_CPE_HOURS;
  return {
    state: trainingCellState(done, year, today),
    detail: `${fmtHours(coreHours)}/${ADMIN_CORE_HOURS} h core · ${fmtHours(cpeHours)}/${ADMIN_CPE_HOURS} h CPE`,
  };
}

const CELL_TO_ITEM: Record<CellState, ItemStatus> = { complete: "ok", open: "ok", due_soon: "due_soon", overdue: "overdue" };

// ─── CPR / First Aid / Heimlich ─────────────────────────────────────────────

/** Latest of several expiry dates, ignoring blanks. */
export const latestDate = (...dates: Array<string | undefined | null>): string | undefined =>
  dates.filter((d): d is string => !!d).sort().pop();

export const isActiveOn = (expiry: string | undefined, date: string) => !!expiry && expiry >= date;

// ─── 24/7 CPR coverage per scheduled shift ──────────────────────────────────

export type CprShift = { id: string; date: string; startTime: string; endTime: string; hasCpr: boolean; staffName: string };
export type CprShiftGap = {
  id: string; date: string; startTime: string; endTime: string; staffName: string;
  /** Parts of the shift with no CPR-certified staff on duty (HH:MM, may wrap past midnight) */
  uncovered: Array<{ start: string; end: string }>;
  /** True when nobody with CPR overlaps the shift at all */
  none: boolean;
};

const DAY_MIN = 1440;
const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
const dayMin = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / 60_000);
const clock = (abs: number) => {
  const m = ((abs % DAY_MIN) + DAY_MIN) % DAY_MIN;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

function absRange(s: Pick<CprShift, "date" | "startTime" | "endTime">): [number, number] {
  const start = dayMin(s.date) + toMin(s.startTime);
  let end = dayMin(s.date) + toMin(s.endTime);
  if (end <= start) end += DAY_MIN; // overnight (or a full 24-hour shift)
  return [start, end];
}

/**
 * Every scheduled shift that has any stretch with no active CPR-certified staff on duty.
 * A shift worked by a CPR-certified person covers itself.
 */
export function cprShiftGaps(shifts: CprShift[]): CprShiftGap[] {
  const covers = shifts.filter((s) => s.hasCpr).map(absRange).sort((a, b) => a[0] - b[0]);
  const gaps: CprShiftGap[] = [];
  for (const s of shifts) {
    if (s.hasCpr) continue;
    const [start, end] = absRange(s);
    const uncovered: Array<[number, number]> = [];
    let cursor = start;
    for (const [cs, ce] of covers) {
      if (ce <= cursor || cs >= end) continue;
      if (cs > cursor) uncovered.push([cursor, cs]);
      cursor = Math.max(cursor, ce);
      if (cursor >= end) break;
    }
    if (cursor < end) uncovered.push([cursor, end]);
    if (uncovered.length === 0) continue;
    const none = uncovered.length === 1 && uncovered[0][0] === start && uncovered[0][1] === end;
    gaps.push({
      id: s.id, date: s.date, startTime: s.startTime, endTime: s.endTime, staffName: s.staffName, none,
      uncovered: uncovered.map(([a, b]) => ({ start: clock(a), end: clock(b) })),
    });
  }
  return gaps.sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
}

// ─── Survey readiness items ─────────────────────────────────────────────────

export type StaffReadinessInput = {
  userId: string;
  name: string;
  isAdministrator: boolean;
  dacs: DacsState;
  tb: TbInput;
  orientation: OrientationInput;
  oneOnOne: OneOnOneInput;
  trainingDone: number;
  trainingTotal: number;
  coreHours: number;
  cpeHours: number;
};

const item = (area: AreaKey, rest: Omit<ReadinessItem, "area" | "owner">): ReadinessItem => ({ area, owner: AREA_OWNER[area], ...rest });
const staffLink = (userId: string) => `/compliance?tab=readiness&staff=${userId}`;

/** Every Phase 4 readiness item for one employee. */
export function staffReadinessItems(s: StaffReadinessInput, today: string): ReadinessItem[] {
  const year = Number(today.slice(0, 4));
  const yearEnd = `${year}-12-31`;
  const link = staffLink(s.userId);
  const dacs = dacsDue(s.dacs, today);
  const tb = tbDue(s.tb, today);
  const orient = orientationProgress(s.orientation, today);
  const one = oneOnOneProgress(s.oneOnOne, today);
  const out: ReadinessItem[] = [
    item("staff", { key: `dacs:${s.userId}`, title: `${s.name} · DACS clearance`, link, ...dacs }),
    item("staff", { key: `tb:${s.userId}`, title: `${s.name} · TB testing`, link, ...tb }),
    item("orientation", { key: `orientation:${s.userId}`, title: `${s.name} · 30-day orientation`, link, status: orient.status, dueDate: orient.dueDate, detail: orient.detail }),
  ];
  if (one.required) {
    out.push(item("orientation", { key: `oneonone:${s.userId}`, title: `${s.name} · 16-hour 1:1 training`, link, status: one.status, dueDate: one.dueDate, detail: one.detail }));
  }
  const trainingState = trainingCellState(s.trainingDone >= s.trainingTotal, year, today);
  out.push(item("training", {
    key: `training:${s.userId}`, title: `${s.name} · Annual in-service`,
    detail: `${Math.min(s.trainingDone, s.trainingTotal)} of ${s.trainingTotal} topics done`,
    status: CELL_TO_ITEM[trainingState], dueDate: yearEnd, link: "/compliance?tab=matrix",
  }));
  if (s.isAdministrator) {
    const c = cpeState(s.coreHours, s.cpeHours, year, today);
    out.push(item("training", {
      key: `cpe:${s.userId}`, title: `${s.name} · Administrator CPE`, detail: c.detail,
      status: CELL_TO_ITEM[c.state], dueDate: yearEnd, link: "/compliance?tab=matrix",
    }));
  }
  return out;
}

/** One critical item per shift with a CPR gap; one passing item when every shift is covered. */
export function cprCoverageItems(gaps: CprShiftGap[], shiftCount: number, through: string): ReadinessItem[] {
  if (gaps.length === 0) {
    return shiftCount === 0 ? [] : [item("cpr", {
      key: "cpr:all", title: "CPR coverage · scheduled shifts", detail: `All ${shiftCount} upcoming shifts have CPR-certified staff`,
      status: "ok", dueDate: through, link: "/scheduling",
    })];
  }
  return gaps.map((g) => item("cpr", {
    key: `cpr:${g.id}`, title: `No CPR coverage · ${g.date} ${g.startTime}–${g.endTime}`,
    detail: `${g.staffName}'s shift${g.none ? "" : ` (${g.uncovered.map((u) => `${u.start}–${u.end}`).join(", ")})`} has no CPR-certified staff on duty`,
    status: "overdue", dueDate: g.date, link: "/scheduling",
  }));
}
