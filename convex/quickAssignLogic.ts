// Pure rules for Quick Assign: what each request type creates and who it goes to.

export const ASSIGN_KINDS = ["task", "care", "maintenance", "laundry", "phone_mount", "tv_mount"] as const;
export type AssignKind = (typeof ASSIGN_KINDS)[number];

/** Department requests become tracked work orders for the Maintenance Director. */
export const DEPARTMENT_KINDS = ["maintenance", "laundry", "phone_mount", "tv_mount"] as const;
export type DepartmentKind = (typeof DEPARTMENT_KINDS)[number];

export const ASSIGN_LABELS: Record<AssignKind, string> = {
  task: "Resident task",
  care: "Care item",
  maintenance: "Maintenance",
  laundry: "Laundry",
  phone_mount: "Phone",
  tv_mount: "TV Mount",
};

/** The existing work order types each department request maps to. */
export const WORK_ORDER_TYPE: Record<DepartmentKind, "general" | "laundry" | "phone_mount" | "tv_mount"> = {
  maintenance: "general",
  laundry: "laundry",
  phone_mount: "phone_mount",
  tv_mount: "tv_mount",
};

/** Days until a department request is due, by priority. */
const DUE_DAYS: Record<"low" | "normal" | "urgent", number> = { urgent: 0, normal: 2, low: 5 };

export const isDepartmentKind = (k: AssignKind): k is DepartmentKind => (DEPARTMENT_KINDS as readonly string[]).includes(k);

export const MAX_TITLE = 140;
export const MAX_DETAILS = 1000;

export type AssignInput = { kind: AssignKind; title: string; details?: string; hasResident: boolean; dueDate?: string };

/** Error text for a quick-assign request, or null when it can be saved. */
export function assignProblem(input: AssignInput): string | null {
  const title = input.title.trim();
  if (!title) return "Say what needs doing";
  if (title.length > MAX_TITLE) return `Keep the title under ${MAX_TITLE} characters`;
  if ((input.details?.length ?? 0) > MAX_DETAILS) return `Keep details under ${MAX_DETAILS} characters`;
  if ((input.kind === "task" || input.kind === "care") && !input.hasResident) return "Pick the resident this is for";
  if (input.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) return "Pick a valid due date";
  return null;
}

/** The given due date, or one set by priority for department requests. */
export function defaultDueDate(today: string, priority: "low" | "normal" | "urgent"): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + DUE_DAYS[priority]);
  return d.toISOString().slice(0, 10);
}

type StaffLike = { _id: string; role?: string; title?: string; isActive?: boolean; name?: string };

/**
 * The Maintenance Director: a maintenance staff member titled "director", else the first
 * active maintenance staff member, else null (the order stays unassigned but still notifies).
 */
export function pickMaintenanceDirector<T extends StaffLike>(staff: T[]): T | null {
  const maintenance = staff.filter((s) => s.role === "maintenance" && s.isActive !== false);
  return maintenance.find((s) => /director/i.test(s.title ?? "")) ?? maintenance[0] ?? null;
}
