// Utah R432-270 survey readiness: one due-date / overdue engine across every recurring requirement.
// Pure functions only, so the rules are unit-tested and the query just gathers rows.
import { addDaysToDate, reviewStatus, type ReviewStatus } from "./clinicalReviewLogic.ts";

export const AREAS = {
  assessments: { label: "RN assessments", rule: "R432-270-13" },
  service_plans: { label: "Service plans", rule: "R432-270-14" },
  family_notice: { label: "Family notification", rule: "R432-270-8" },
  med_cosign: { label: "Med change co-signs", rule: "R432-270-19(12)" },
  med_review: { label: "Medication reviews", rule: "R432-270-19(10)" },
  drills: { label: "Fire & disaster drills", rule: "R432-270-26(8)" },
  staff: { label: "Staff DACS & TB", rule: "R432-270-9 · UCA 26B-2-120" },
  orientation: { label: "Orientation & 16-hr 1:1", rule: "R432-270-9(7)-(9)" },
  training: { label: "Annual training & CPE", rule: "R432-270-9(10)-(11) · R432-270-16(3)" },
  cpr: { label: "24/7 CPR coverage", rule: "R432-270-27(1)" },
} as const;
export type AreaKey = keyof typeof AREAS;
export const AREA_KEYS = Object.keys(AREAS) as AreaKey[];

export const OWNERS = { nursing: "Nursing", admin: "Administrator", hr: "HR / Staffing" } as const;
export type OwnerKey = keyof typeof OWNERS;

export const AREA_OWNER: Record<AreaKey, OwnerKey> = {
  assessments: "nursing", service_plans: "admin", family_notice: "nursing", med_cosign: "nursing",
  med_review: "nursing", drills: "admin", staff: "hr", orientation: "hr", training: "hr", cpr: "admin",
};

export type ItemStatus = ReviewStatus; // "overdue" | "due_soon" | "ok"

export type ReadinessItem = {
  key: string;
  area: AreaKey;
  owner: OwnerKey;
  title: string;
  detail: string;
  status: ItemStatus;
  /** YYYY-MM-DD; null when there is nothing on file to date from */
  dueDate: string | null;
  /** Exact screen that fixes it */
  link: string;
};

/** Days before a staff credential expires that it shows as due soon. */
export const CREDENTIAL_SOON_DAYS = 30;
const SHIFTS = ["day", "evening", "night"] as const;
const SHIFT_LABELS = { day: "Day", evening: "Evening", night: "Night" } as const;
// Partial credit so "due soon" lowers the score a little and "overdue" a lot
const POINTS: Record<ItemStatus, number> = { ok: 1, due_soon: 0.75, overdue: 0 };

const item = (area: AreaKey, rest: Omit<ReadinessItem, "area" | "owner">): ReadinessItem => ({ area, owner: AREA_OWNER[area], ...rest });

/** "missing" means nothing to date from; treat as overdue because a surveyor would cite it. */
export const fromDue = (status: ReviewStatus | "missing"): ItemStatus => (status === "missing" ? "overdue" : status);

// ─── Drills ─────────────────────────────────────────────────────────────────

export type DrillRow = { drillType: "fire" | "disaster"; drillDate: string; shift: string };

const quarterOf = (date: string) => Math.floor((Number(date.slice(5, 7)) - 1) / 3); // 0-3
const quarterRange = (year: number, q: number) => {
  const start = `${year}-${String(q * 3 + 1).padStart(2, "0")}-01`;
  const end = addDaysToDate(q === 3 ? `${year + 1}-01-01` : `${year}-${String(q * 3 + 4).padStart(2, "0")}-01`, -1);
  return { start, end };
};
const halfRange = (year: number, h: number) => (h === 0 ? { start: `${year}-01-01`, end: `${year}-06-30` } : { start: `${year}-07-01`, end: `${year}-12-31` });

function periodStatus(done: boolean, end: string, today: string): ItemStatus {
  if (done) return "ok";
  return reviewStatus(end, today);
}

/** Fire drill each shift every quarter, disaster drill every 6 months. Checks this period and the last one. */
export function drillItems(drills: DrillRow[], today: string): ReadinessItem[] {
  const year = Number(today.slice(0, 4));
  const q = quarterOf(today);
  const quarters = [{ year, q }, q === 0 ? { year: year - 1, q: 3 } : { year, q: q - 1 }];
  const out: ReadinessItem[] = [];
  for (const [i, p] of quarters.entries()) {
    const { start, end } = quarterRange(p.year, p.q);
    const inQuarter = drills.filter((d) => d.drillType === "fire" && d.drillDate >= start && d.drillDate <= end);
    for (const shift of SHIFTS) {
      const done = inQuarter.some((d) => d.shift === shift || d.shift === "all");
      // Last quarter only matters if it was missed
      if (i === 1 && done) continue;
      out.push(item("drills", {
        key: `fire:${p.year}Q${p.q + 1}:${shift}`,
        title: `Fire drill · ${SHIFT_LABELS[shift]} shift · Q${p.q + 1} ${p.year}`,
        detail: done ? "Done this quarter" : `Due by end of Q${p.q + 1}`,
        status: periodStatus(done, end, today),
        dueDate: end,
        link: "/compliance?tab=drills",
      }));
    }
  }
  const h = Number(today.slice(5, 7)) <= 6 ? 0 : 1;
  const halves = [{ year, h }, h === 0 ? { year: year - 1, h: 1 } : { year, h: 0 }];
  for (const [i, p] of halves.entries()) {
    const { start, end } = halfRange(p.year, p.h);
    const done = drills.some((d) => d.drillType === "disaster" && d.drillDate >= start && d.drillDate <= end);
    if (i === 1 && done) continue;
    out.push(item("drills", {
      key: `disaster:${p.year}H${p.h + 1}`,
      title: `Disaster drill · ${p.h === 0 ? "Jan–Jun" : "Jul–Dec"} ${p.year}`,
      detail: done ? "Done this half-year" : "Semi-annual disaster drill",
      status: periodStatus(done, end, today),
      dueDate: end,
      link: "/compliance?tab=drills",
    }));
  }
  return out;
}

// ─── Staff ──────────────────────────────────────────────────────────────────

export type StaffInput = {
  userId: string;
  name: string;
  /** Latest expiry per credential type; undefined = not on file, "" = on file without expiry */
  dacsExpiry?: string;
  tbExpiry?: string;
  trainingTopicsDone: number;
  trainingTopicsTotal: number;
};

export function credentialStatus(expiry: string | undefined, today: string): { status: ItemStatus; dueDate: string | null; detail: string } {
  if (expiry === undefined) return { status: "overdue", dueDate: null, detail: "Not on file" };
  if (expiry === "") return { status: "ok", dueDate: null, detail: "On file" };
  if (expiry < today) return { status: "overdue", dueDate: expiry, detail: "Expired" };
  if (expiry <= addDaysToDate(today, CREDENTIAL_SOON_DAYS)) return { status: "due_soon", dueDate: expiry, detail: "Expires soon" };
  return { status: "ok", dueDate: expiry, detail: "Current" };
}

export function staffItems(staff: StaffInput[], today: string): ReadinessItem[] {
  const yearEnd = `${today.slice(0, 4)}-12-31`;
  const out: ReadinessItem[] = [];
  for (const s of staff) {
    for (const [kind, label, expiry] of [["dacs", "DACS background clearance", s.dacsExpiry], ["tb", "TB test", s.tbExpiry]] as const) {
      const c = credentialStatus(expiry, today);
      out.push(item("staff", { key: `${kind}:${s.userId}`, title: `${s.name} · ${label}`, detail: c.detail, status: c.status, dueDate: c.dueDate, link: "/compliance?tab=certifications" }));
    }
    const done = s.trainingTopicsDone >= s.trainingTopicsTotal;
    out.push(item("staff", {
      key: `training:${s.userId}`,
      title: `${s.name} · Annual training`,
      detail: `${Math.min(s.trainingTopicsDone, s.trainingTopicsTotal)} of ${s.trainingTopicsTotal} topics done`,
      status: done ? "ok" : reviewStatus(yearEnd, today),
      dueDate: yearEnd,
      link: "/compliance?tab=training",
    }));
  }
  return out;
}

// ─── Deadlines measured in hours ────────────────────────────────────────────

/** Pending 24-hr notice or 72-hr co-sign: overdue once past the deadline, otherwise due soon. */
export function hourDeadlineStatus(deadlineIso: string, nowMs: number): ItemStatus {
  return new Date(deadlineIso).getTime() < nowMs ? "overdue" : "due_soon";
}

// ─── Score ──────────────────────────────────────────────────────────────────

export type AreaScore = {
  area: AreaKey;
  label: string;
  rule: string;
  score: number;
  total: number;
  overdue: number;
  dueSoon: number;
  tone: "critical" | "warning" | "success";
};

export function areaScore(area: AreaKey, items: ReadinessItem[]): AreaScore {
  const mine = items.filter((i) => i.area === area);
  const overdue = mine.filter((i) => i.status === "overdue").length;
  const dueSoon = mine.filter((i) => i.status === "due_soon").length;
  const score = mine.length === 0 ? 100 : Math.round((100 * mine.reduce((s, i) => s + POINTS[i.status], 0)) / mine.length);
  return {
    area, label: AREAS[area].label, rule: AREAS[area].rule, score, total: mine.length, overdue, dueSoon,
    tone: overdue > 0 ? "critical" : dueSoon > 0 ? "warning" : "success",
  };
}

/** Overall 0-100: each area weighs the same, so one big area can't hide a small failing one. */
export function readinessScore(items: ReadinessItem[], areas: AreaKey[] = AREA_KEYS): { score: number; areas: AreaScore[] } {
  const scored = areas.map((a) => areaScore(a, items));
  const counted = scored.filter((a) => a.total > 0);
  const score = counted.length === 0 ? 100 : Math.round(counted.reduce((s, a) => s + a.score, 0) / counted.length);
  return { score, areas: scored };
}

export const scoreTone = (score: number): "critical" | "warning" | "success" => (score >= 90 ? "success" : score >= 75 ? "warning" : "critical");

const STATUS_RANK: Record<ItemStatus, number> = { overdue: 0, due_soon: 1, ok: 2 };

/** Worst first, then soonest due. */
export function sortItems(items: ReadinessItem[]): ReadinessItem[] {
  return [...items].sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || (a.dueDate ?? "").localeCompare(b.dueDate ?? ""));
}
