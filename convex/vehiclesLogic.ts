// Resident transport vehicles: weekly inspection, service log, and driver training
// approved by the Executive Director (the community administrator).

export const LOG_KINDS = ["inspection", "oil", "tires_brakes", "repair", "other"] as const;
export type LogKind = (typeof LOG_KINDS)[number];
export const LOG_LABEL: Record<LogKind, string> = {
  inspection: "Weekly inspection",
  oil: "Oil change",
  tires_brakes: "Tires or brakes",
  repair: "Repair",
  other: "Other service",
};

export const INSPECTION_DAYS = 7;
/** A service due within this many days (or miles) shows a warning. */
export const SERVICE_WARNING_DAYS = 14;
export const SERVICE_WARNING_MILES = 500;
export const MAX_VEHICLES = 25;
export const MAX_TEXT = 120;
export const MAX_NOTES = 1000;
export const MAX_MILEAGE = 2_000_000;

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export type Level = "overdue" | "soon" | "ok";
export type Status = { level: Level; text: string };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Inspections are weekly: overdue after 7 days, due soon on day 6 and 7. */
export function inspectionStatus(lastInspection: string | null, today: string): Status {
  if (!lastInspection) return { level: "overdue", text: "No inspection logged yet" };
  const age = daysBetween(lastInspection, today);
  if (age > INSPECTION_DAYS) return { level: "overdue", text: `Inspection overdue by ${plural(age - INSPECTION_DAYS, "day")}` };
  if (age >= INSPECTION_DAYS - 1) return { level: "soon", text: age === INSPECTION_DAYS ? "Inspection due today" : "Inspection due tomorrow" };
  return { level: "ok", text: age === 0 ? "Inspected today" : `Inspected ${plural(age, "day")} ago` };
}

export type ServiceDue = { nextDueDate?: string; nextDueMiles?: number };

/** Next service from the latest service entry, by date and/or mileage. Null when nothing is scheduled. */
export function serviceStatus(due: ServiceDue | null, currentMiles: number | null, today: string): Status | null {
  if (!due || (!due.nextDueDate && due.nextDueMiles === undefined)) return null;
  const results: Status[] = [];
  if (due.nextDueDate) {
    const left = daysBetween(today, due.nextDueDate);
    if (left < 0) results.push({ level: "overdue", text: `Service overdue by ${plural(-left, "day")}` });
    else if (left <= SERVICE_WARNING_DAYS) results.push({ level: "soon", text: left === 0 ? "Service due today" : `Service due in ${plural(left, "day")}` });
    else results.push({ level: "ok", text: `Next service ${due.nextDueDate}` });
  }
  if (due.nextDueMiles !== undefined && currentMiles !== null) {
    const left = due.nextDueMiles - currentMiles;
    if (left <= 0) results.push({ level: "overdue", text: `Service overdue by ${Math.abs(left).toLocaleString("en-US")} miles` });
    else if (left <= SERVICE_WARNING_MILES) results.push({ level: "soon", text: `Service due in ${left.toLocaleString("en-US")} miles` });
    else results.push({ level: "ok", text: `Next service at ${due.nextDueMiles.toLocaleString("en-US")} miles` });
  } else if (due.nextDueMiles !== undefined) {
    results.push({ level: "ok", text: `Next service at ${due.nextDueMiles.toLocaleString("en-US")} miles` });
  }
  const rank: Record<Level, number> = { overdue: 2, soon: 1, ok: 0 };
  return results.sort((a, b) => rank[b.level] - rank[a.level])[0];
}

export const worst = (...levels: Level[]): Level =>
  levels.includes("overdue") ? "overdue" : levels.includes("soon") ? "soon" : "ok";

export type VehicleInput = { name: string; plate?: string; seats?: number; wheelchair: boolean };

export function validateVehicle(v: VehicleInput): string | null {
  if (!v.name.trim()) return "Enter the vehicle name";
  if (v.name.length > MAX_TEXT || (v.plate?.length ?? 0) > 20) return "That entry is too long";
  if (v.seats !== undefined && (!Number.isInteger(v.seats) || v.seats < 1 || v.seats > 60)) return "Seats must be a whole number from 1 to 60";
  return null;
}

export type LogInput = {
  kind: string; date: string; mileage?: number; nextDueDate?: string; nextDueMiles?: number;
  passed?: boolean; notes?: string;
};

export function validateLog(l: LogInput, latestAllowed: string): string | null {
  if (!(LOG_KINDS as readonly string[]).includes(l.kind)) return "Pick what was done";
  if (!isDate(l.date) || l.date < "2000-01-01") return "Enter the date";
  if (l.date > latestAllowed) return "The date can't be in the future";
  const badMiles = (m: number | undefined) => m !== undefined && (!Number.isInteger(m) || m < 0 || m > MAX_MILEAGE);
  if (badMiles(l.mileage) || badMiles(l.nextDueMiles)) return "Mileage must be a whole number";
  if (l.kind === "inspection") {
    if (l.passed === undefined) return "Mark whether the vehicle passed";
    if (l.passed === false && !l.notes?.trim()) return "Describe the problem found";
    if (l.nextDueDate || l.nextDueMiles !== undefined) return "Inspections don't set a next service";
  } else {
    if (l.nextDueDate && (!isDate(l.nextDueDate) || l.nextDueDate <= l.date)) return "Next service date must be after the service date";
    if (l.nextDueMiles !== undefined && l.mileage !== undefined && l.nextDueMiles <= l.mileage) return "Next service mileage must be above the current mileage";
  }
  if ((l.notes?.length ?? 0) > MAX_NOTES) return "Notes are too long";
  return null;
}

export type TrainingInput = { staffName: string; date: string; topic: string; expires?: string; notes?: string };

export function validateTraining(t: TrainingInput, latestAllowed: string): string | null {
  if (!t.staffName.trim()) return "Pick the staff member";
  if (!t.topic.trim()) return "Enter what the training covered";
  if (t.staffName.length > MAX_TEXT || t.topic.length > MAX_TEXT) return "That entry is too long";
  if (!isDate(t.date) || t.date < "2000-01-01") return "Enter the training date";
  if (t.date > latestAllowed) return "The training date can't be in the future";
  if (t.expires && (!isDate(t.expires) || t.expires <= t.date)) return "Renewal date must be after the training date";
  if ((t.notes?.length ?? 0) > MAX_NOTES) return "Notes are too long";
  return null;
}

export type TrainingState = "approved" | "pending" | "expired";

/** A training counts only once approved, and stops counting after its renewal date. */
export function trainingState(t: { approvedAt?: string; expires?: string }, today: string): TrainingState {
  if (t.expires && t.expires < today) return "expired";
  return t.approvedAt ? "approved" : "pending";
}
