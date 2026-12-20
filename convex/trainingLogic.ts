// Pure R432-270 staff training rules shared by the backend and the UI.
import { addDays } from "./timeClockLogic.ts";

export const ORIENTATION_DAYS = 30;      // R432-270-8(8)(b)
export const ANNUAL_DAYS = 365;          // in-service and core competencies are annual
export const DUE_SOON_DAYS = 30;
export const ONE_ON_ONE_HOURS = 16;      // R432-270-8(9)(a)(iii)
export const ADMIN_CORE_HOURS = 4;       // R432-270-8(11)
export const ADMIN_CE_HOURS = 6;         // R432-270-8(11): continuing professional education each year
export const ADMIN_CE_IN_PERSON = 5;     // at least 5 of the 6 hours in person
export const TB_DAYS = 14;               // R432-270-8(15): TB skin test within two weeks of hire

export const TRAINING_KINDS = ["orientation", "one_on_one", "inservice", "competency", "admin_ce"] as const;
export type TrainingKind = (typeof TRAINING_KINDS)[number];

export const KIND_LABELS: Record<TrainingKind, string> = {
  orientation: "Orientation",
  one_on_one: "One-on-one job training",
  inservice: "In-service",
  competency: "Core competency",
  admin_ce: "Administrator continuing education",
};

/** Delivery methods; "Online program" hours don't count toward the in-person administrator hours. */
export const ONLINE_METHOD = "Online program";

/** R432-270-8(8)(b): what orientation must cover. */
export const ORIENTATION_ITEMS = [
  { key: "ethics_rights", label: "Ethics, confidentiality & resident rights" },
  { key: "core_competency", label: "Approved core competency training" },
  { key: "job_description", label: "Job description review" },
  { key: "abuse_reporting", label: "Reporting abuse, neglect & exploitation" },
  { key: "fire_disaster", label: "Fire & disaster plan" },
  { key: "policies", label: "Facility policies & procedures" },
] as const;

/** R432-270-3(5): the 12 core competencies, required on hire and annually. */
export const CORE_COMPETENCIES = [
  { key: "communication", label: "Communication" },
  { key: "person_centered", label: "Person-centered care principles & practices" },
  { key: "observation", label: "Observation" },
  { key: "crisis_prevention", label: "Crisis prevention & intervention" },
  { key: "safety", label: "Safety" },
  { key: "professionalism", label: "Professionalism & ethics" },
  { key: "empowerment", label: "Empowerment, advocacy & resident rights" },
  { key: "health_wellness", label: "Health & wellness" },
  { key: "community_living", label: "Community living skills & supports" },
  { key: "cultural_competency", label: "Cultural competency & community inclusion" },
  { key: "dementia", label: "Dementia care competencies" },
  { key: "self_development", label: "Training & self-development" },
] as const;

/** R432-270-8(10)(b): annual in-service subjects. Keys match the older compliance checklist. */
export const INSERVICE_TOPICS = [
  { key: "abuse_neglect", label: "Abuse & neglect reporting" },
  { key: "accident_prevention", label: "Accident prevention & safe water temperatures" },
  { key: "communication", label: "Communication that enhances dignity" },
  { key: "dementia", label: "Dementia & Alzheimer's" },
  { key: "first_aid", label: "First aid" },
  { key: "housekeeping", label: "Good housekeeping" },
  { key: "nutrition", label: "Nutrition, menus & food storage" },
  { key: "personal_care", label: "Personal & social care" },
  { key: "medication_assistance", label: "Assisting with medication" },
  { key: "recognizing_illness", label: "Recognizing early signs of illness" },
  { key: "resident_rights", label: "Resident rights" },
  { key: "core_competency_review", label: "Core competency review" },
] as const;

/** Who records training and signs as supervisor. */
export const TRAINING_MANAGER_ROLES = new Set(["corporate", "admin", "nursing", "clinical"]);

/** Roles that give hands-on care and need the 16 hours of one-on-one training. */
export const DIRECT_CARE_ROLES = new Set(["cna", "med_tech", "nursing", "clinical"]);

export type ReqStatus = "complete" | "due_soon" | "not_yet_due" | "overdue" | "missing" | "not_applicable";

export type Evidence = {
  kind: TrainingKind;
  date: string;               // YYYY-MM-DD
  hours?: number;
  topics: string[];
  competencies: string[];
  orientationItems: string[];
  online?: boolean;
};

export type ItemStatus = { key: string; label: string; status: ReqStatus; lastDate?: string; dueDate?: string };
export type Requirement = {
  key: "orientation" | "one_on_one" | "competencies" | "inservice" | "health_eval" | "tb_test" | "admin_hours" | "admin_ce";
  label: string;
  rule: string;
  status: ReqStatus;
  detail: string;
  dueDate?: string;
};
export type StaffEvaluation = {
  status: ReqStatus;
  requirements: Requirement[];
  competencies: ItemStatus[];
  topics: ItemStatus[];
  orientationItems: ItemStatus[];
};

const SEVERITY: Record<ReqStatus, number> = {
  overdue: 5, missing: 4, due_soon: 3, not_yet_due: 2, complete: 1, not_applicable: 0,
};
export const worst = (list: ReqStatus[]): ReqStatus =>
  list.reduce<ReqStatus>((w, s) => (SEVERITY[s] > SEVERITY[w] ? s : w), "not_applicable");
export const needsAttention = (s: ReqStatus) => s === "overdue" || s === "missing" || s === "due_soon";

const maxDate = (dates: string[]) => dates.reduce<string | undefined>((m, d) => (!m || d > m ? d : m), undefined);

/** One annual item: complete until a year after it was last done. */
function annualStatus(lastDate: string | undefined, firstDue: string | undefined, today: string) {
  const dueDate = lastDate ? addDays(lastDate, ANNUAL_DAYS) : firstDue;
  if (!dueDate) return { status: "missing" as const, dueDate };
  if (dueDate < today) return { status: "overdue" as const, dueDate };
  if (!lastDate) return { status: (dueDate <= addDays(today, DUE_SOON_DAYS) ? "due_soon" : "not_yet_due") as ReqStatus, dueDate };
  return { status: (dueDate <= addDays(today, DUE_SOON_DAYS) ? "due_soon" : "complete") as ReqStatus, dueDate };
}

function annualItems(
  items: readonly { key: string; label: string }[],
  evidence: Evidence[],
  pick: (e: Evidence) => string[],
  firstDue: string | undefined,
  today: string,
): ItemStatus[] {
  return items.map((item) => {
    const lastDate = maxDate(evidence.filter((e) => e.date <= today && pick(e).includes(item.key)).map((e) => e.date));
    return { ...item, lastDate, ...annualStatus(lastDate, firstDue, today) };
  });
}

function rollup(items: ItemStatus[]) {
  const done = items.filter((i) => i.status === "complete" || i.status === "due_soon").length;
  const nextDue = items.map((i) => i.dueDate).filter((d): d is string => !!d).sort()[0];
  return { done, status: worst(items.map((i) => i.status)), nextDue };
}

/** R432-270-8(15): TB skin test within two weeks of hire, unless a known positive reaction is on file. */
export function tbRequirement(hireDate: string | null, testDate: string | null, positive: boolean, today: string): Requirement {
  const base = { key: "tb_test" as const, label: "TB skin test within 2 weeks of hire", rule: "R432-270-8(15)" };
  if (positive) return { ...base, status: "not_applicable", detail: "Known positive reaction on file, skin test not required" };
  const dueDate = hireDate ? addDays(hireDate, TB_DAYS) : undefined;
  if (testDate) {
    const late = !!dueDate && testDate > dueDate;
    return { ...base, status: "complete", detail: `Tested ${testDate}${late ? ", later than 2 weeks after hire" : ""}` };
  }
  if (!dueDate) return { ...base, status: "missing", detail: "No TB test or hire date on file" };
  return { ...base, dueDate, status: dueDate < today ? "overdue" : "due_soon", detail: `No TB test on file, due ${dueDate}` };
}

/** R432-270-8(11): administrators complete 6 hours of continuing education a year, 5 in person. */
export function adminCeRequirement(evidence: Evidence[], today: string): Requirement {
  const since = addDays(today, -ANNUAL_DAYS);
  const recent = evidence.filter((e) => e.kind === "admin_ce" && e.date > since && e.date <= today);
  const hours = recent.reduce((s, e) => s + (e.hours ?? 0), 0);
  const inPerson = recent.filter((e) => !e.online).reduce((s, e) => s + (e.hours ?? 0), 0);
  const ok = hours >= ADMIN_CE_HOURS && inPerson >= ADMIN_CE_IN_PERSON;
  // Due again a year after the oldest hours in the window drop off
  const oldest = recent.map((e) => e.date).sort()[0];
  return {
    key: "admin_ce", label: "Administrator continuing education", rule: "R432-270-8(11)",
    status: ok ? (oldest && addDays(oldest, ANNUAL_DAYS) <= addDays(today, DUE_SOON_DAYS) ? "due_soon" : "complete") : "missing",
    dueDate: ok && oldest ? addDays(oldest, ANNUAL_DAYS) : undefined,
    detail: `${hours} of ${ADMIN_CE_HOURS} hours in the last year, ${inPerson} in person (${ADMIN_CE_IN_PERSON} needed)`,
  };
}

export function evaluateStaff(input: {
  role: string | null;
  hireDate: string | null;
  today: string;
  evidence: Evidence[];
  hasHealthEval: boolean;
  /** Latest TB skin test date on file, if any. */
  tbTestDate?: string | null;
  /** Known positive reaction recorded on the health evaluation; exempt from the skin test. */
  tbPositive?: boolean;
}): StaffEvaluation {
  const { role, hireDate, today, evidence } = input;
  const orientationDue = hireDate ? addDays(hireDate, ORIENTATION_DAYS) : undefined;

  // Orientation: every required item covered by an orientation record
  const orientationItems: ItemStatus[] = ORIENTATION_ITEMS.map((item) => {
    const lastDate = maxDate(evidence.filter((e) => e.kind === "orientation" && e.orientationItems.includes(item.key)).map((e) => e.date));
    const status: ReqStatus = lastDate ? "complete" : !orientationDue ? "missing" : orientationDue < today ? "overdue" : "not_yet_due";
    return { ...item, lastDate, dueDate: orientationDue, status };
  });
  const orientationDone = orientationItems.filter((i) => i.status === "complete").length;
  const orientationStatus = worst(orientationItems.map((i) => i.status));

  const requirements: Requirement[] = [{
    key: "orientation", label: "New-hire orientation", rule: "R432-270-8(8)",
    status: orientationStatus, dueDate: orientationDue,
    detail: orientationDone === ORIENTATION_ITEMS.length
      ? "All orientation topics documented"
      : `${orientationDone} of ${ORIENTATION_ITEMS.length} topics documented${orientationDue ? `, due ${orientationDue}` : ", no hire date on file"}`,
  }];

  // 16 hours one-on-one for direct care; certified nurse aides are exempt
  if (role && DIRECT_CARE_ROLES.has(role)) {
    const hours = evidence.filter((e) => e.kind === "one_on_one").reduce((s, e) => s + (e.hours ?? 0), 0);
    const exempt = role === "cna";
    const status: ReqStatus = exempt ? "not_applicable" : hours >= ONE_ON_ONE_HOURS ? "complete"
      : !orientationDue ? "missing" : orientationDue < today ? "overdue" : "not_yet_due";
    requirements.push({
      key: "one_on_one", label: "16 hours one-on-one job training", rule: "R432-270-8(9)", status, dueDate: exempt ? undefined : orientationDue,
      detail: exempt ? "Certified nurse aides are exempt" : `${hours} of ${ONE_ON_ONE_HOURS} hours documented`,
    });
  }

  // Core competencies: first due with orientation, then every year
  const competencies = annualItems(CORE_COMPETENCIES, evidence, (e) => (e.kind === "competency" ? e.competencies : []), orientationDue, today);
  const comp = rollup(competencies);
  requirements.push({
    key: "competencies", label: "Core competencies", rule: "R432-270-8(9), 20(3)(d)", status: comp.status, dueDate: comp.nextDue,
    detail: `${comp.done} of ${CORE_COMPETENCIES.length} current`,
  });

  // In-service: new hires have their first year
  const topics = annualItems(INSERVICE_TOPICS, evidence, (e) => (e.kind === "inservice" ? e.topics : []), hireDate ? addDays(hireDate, ANNUAL_DAYS) : undefined, today);
  const svc = rollup(topics);
  requirements.push({
    key: "inservice", label: "Annual in-service", rule: "R432-270-8(10)", status: svc.status, dueDate: svc.nextDue,
    detail: `${svc.done} of ${INSERVICE_TOPICS.length} subjects current`,
  });

  requirements.push({
    key: "health_eval", label: "Employee health evaluation", rule: "R432-270-8(15)",
    status: input.hasHealthEval ? "complete" : "missing",
    detail: input.hasHealthEval ? "On file" : "Not on file",
  });

  requirements.push(tbRequirement(hireDate, input.tbTestDate ?? null, !!input.tbPositive, today));

  if (role === "admin") {
    const since = addDays(today, -ANNUAL_DAYS);
    const recent = evidence.filter((e) => e.kind === "competency" && e.date > since && e.date <= today);
    const hours = recent.reduce((s, e) => s + (e.hours ?? 0), 0);
    const hasDementia = recent.some((e) => e.competencies.includes("dementia"));
    requirements.push({
      key: "admin_hours", label: "Administrator core competency hours", rule: "R432-270-8(11)",
      status: hours >= ADMIN_CORE_HOURS && hasDementia ? "complete" : "missing",
      detail: `${hours} of ${ADMIN_CORE_HOURS} hours in the last year${hasDementia ? "" : ", dementia training needed"}`,
    });
    requirements.push(adminCeRequirement(evidence, today));
  }

  return {
    status: worst(requirements.map((r) => r.status)),
    requirements,
    competencies,
    topics,
    orientationItems,
  };
}
